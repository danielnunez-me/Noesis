import { createHash, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  mirroredInventoryLevels,
  mirroredItems,
  mirroredReceiptLines,
  mirroredReceipts,
  posConnections,
  stores,
  syncCursors,
  syncRuns,
} from "@/lib/db/schema";
import { decryptToken } from "@/lib/crypto/tokens";
import {
  LOYVERSE_PATHS,
  loyverseConnector,
} from "@/modules/integrations/loyverse";
import { LOCAL_BUSINESS_ID } from "./ensure-local-connection";

function stableId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

function asString(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function asNumberString(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v === "string" && v.trim()) return v;
  return null;
}

function asDate(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

async function upsertCursor(params: {
  tenantId: string;
  connectionId: string;
  resource: string;
  cursor: string | null;
  watermarkAt: Date | null;
  status: string;
}) {
  const db = getDb();
  const id = stableId("cursor", params.connectionId, params.resource);
  const existing = await db.query.syncCursors.findFirst({
    where: and(
      eq(syncCursors.connectionId, params.connectionId),
      eq(syncCursors.resource, params.resource),
    ),
  });
  const now = new Date();
  if (!existing) {
    await db.insert(syncCursors).values({
      id,
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      resource: params.resource,
      cursor: params.cursor ?? undefined,
      watermarkAt: params.watermarkAt ?? undefined,
      status: params.status,
      updatedAt: now,
    });
  } else {
    await db
      .update(syncCursors)
      .set({
        cursor: params.cursor,
        watermarkAt: params.watermarkAt,
        status: params.status,
        updatedAt: now,
      })
      .where(eq(syncCursors.id, existing.id));
  }
}

/**
 * Pull official Loyverse resources into Postgres mirrors.
 * AI chat tools must read mirrors only — never call Loyverse in the hot path.
 */
export async function pullLoyverseIntoMirrors(params: {
  tenantId: string;
  connectionId: string;
  kind?: "backfill" | "incremental";
}): Promise<{
  ok: boolean;
  stats: Record<string, number>;
  message: string;
}> {
  const db = getDb();
  const conn = await db.query.posConnections.findFirst({
    where: eq(posConnections.id, params.connectionId),
  });
  if (!conn?.accessTokenEnc) {
    throw new Error("Conexión POS sin token cifrado.");
  }
  const accessToken = decryptToken(conn.accessTokenEnc);
  const kind = params.kind ?? "backfill";
  const runId = randomUUID();
  const startedAt = new Date();

  await db.insert(syncRuns).values({
    id: runId,
    tenantId: params.tenantId,
    connectionId: params.connectionId,
    kind,
    status: "running",
    startedAt,
  });

  const stats: Record<string, number> = {
    stores: 0,
    items: 0,
    inventory: 0,
    receipts: 0,
    receiptLines: 0,
  };

  try {
    const merchant = (await loyverseConnector.pullMerchant(accessToken)) as {
      id?: string;
      business_name?: string;
    };
    if (merchant?.id) {
      await db
        .update(posConnections)
        .set({
          merchantExternalId: String(merchant.id),
          updatedAt: new Date(),
        })
        .where(eq(posConnections.id, params.connectionId));
    }

    // Incremental watermark for receipts/inventory/items
    const receiptCursor = await db.query.syncCursors.findFirst({
      where: and(
        eq(syncCursors.connectionId, params.connectionId),
        eq(syncCursors.resource, "receipts"),
      ),
    });
    const updatedAtMin =
      kind === "incremental" && receiptCursor?.watermarkAt
        ? receiptCursor.watermarkAt.toISOString()
        : undefined;

    const storeRows = await loyverseConnector.listAllPages(
      accessToken,
      LOYVERSE_PATHS.stores,
      "stores",
    );
    for (const s of storeRows) {
      const ext = asString(s.id);
      if (!ext) continue;
      const id = stableId("store", params.tenantId, ext);
      const name = asString(s.name) ?? `Tienda ${ext}`;
      const existing = await db.query.stores.findFirst({
        where: and(
          eq(stores.tenantId, params.tenantId),
          eq(stores.externalRef, ext),
        ),
      });
      if (!existing) {
        await db.insert(stores).values({
          id,
          tenantId: params.tenantId,
          businessId: LOCAL_BUSINESS_ID,
          externalRef: ext,
          name,
        });
      } else {
        await db
          .update(stores)
          .set({ name, updatedAt: new Date() })
          .where(eq(stores.id, existing.id));
      }
      stats.stores += 1;
    }
    await upsertCursor({
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      resource: "stores",
      cursor: null,
      watermarkAt: new Date(),
      status: "idle",
    });

    const itemRows = await loyverseConnector.listAllPages(
      accessToken,
      LOYVERSE_PATHS.items,
      "items",
      updatedAtMin ? { updated_at_min: updatedAtMin } : undefined,
    );
    for (const item of itemRows) {
      const ext = asString(item.id);
      if (!ext) continue;
      const id = stableId("item", params.tenantId, ext);
      const name = asString(item.item_name) ?? asString(item.name);
      const payload = {
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        externalId: ext,
        name: name ?? undefined,
        categoryExternalId: asString(item.category_id) ?? undefined,
        raw: item,
        updatedAt: new Date(),
      };
      const existing = await db.query.mirroredItems.findFirst({
        where: and(
          eq(mirroredItems.tenantId, params.tenantId),
          eq(mirroredItems.externalId, ext),
        ),
      });
      if (!existing) {
        await db.insert(mirroredItems).values({ id, ...payload, createdAt: new Date() });
      } else {
        await db
          .update(mirroredItems)
          .set(payload)
          .where(eq(mirroredItems.id, existing.id));
      }
      stats.items += 1;
    }
    await upsertCursor({
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      resource: "items",
      cursor: null,
      watermarkAt: new Date(),
      status: "idle",
    });

    const invRows = await loyverseConnector.listAllPages(
      accessToken,
      LOYVERSE_PATHS.inventory,
      "inventory_levels",
      updatedAtMin ? { updated_at_min: updatedAtMin } : undefined,
    );
    for (const lvl of invRows) {
      const variantId = asString(lvl.variant_id);
      const storeId = asString(lvl.store_id);
      if (!variantId || !storeId) continue;
      const id = stableId("inv", params.tenantId, variantId, storeId);
      const inStock =
        typeof lvl.in_stock === "number"
          ? Math.trunc(lvl.in_stock)
          : typeof lvl.in_stock === "string"
            ? Number.parseInt(lvl.in_stock, 10)
            : null;
      const payload = {
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        variantExternalId: variantId,
        storeExternalId: storeId,
        inStock: Number.isFinite(inStock as number) ? (inStock as number) : null,
        updatedAtExternal: asDate(lvl.updated_at),
        raw: lvl,
        updatedAt: new Date(),
      };
      const existing = await db.query.mirroredInventoryLevels.findFirst({
        where: and(
          eq(mirroredInventoryLevels.tenantId, params.tenantId),
          eq(mirroredInventoryLevels.variantExternalId, variantId),
          eq(mirroredInventoryLevels.storeExternalId, storeId),
        ),
      });
      if (!existing) {
        await db.insert(mirroredInventoryLevels).values({ id, ...payload });
      } else {
        await db
          .update(mirroredInventoryLevels)
          .set(payload)
          .where(eq(mirroredInventoryLevels.id, existing.id));
      }
      stats.inventory += 1;
    }
    await upsertCursor({
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      resource: "inventory",
      cursor: null,
      watermarkAt: new Date(),
      status: "idle",
    });

    let maxReceiptUpdated: Date | null = receiptCursor?.watermarkAt ?? null;
    // Bound receipt history for backfill (official created_at_min) to save quota/time.
    const receiptQuery: Record<string, string | undefined> = updatedAtMin
      ? { updated_at_min: updatedAtMin }
      : {
          created_at_min: new Date(
            Date.now() - 30 * 24 * 60 * 60 * 1000,
          ).toISOString(),
        };
    const receiptRows = await loyverseConnector.listAllPages(
      accessToken,
      LOYVERSE_PATHS.receipts,
      "receipts",
      receiptQuery,
      { maxPages: 8 },
    );
    for (const receipt of receiptRows) {
      const ext =
        asString(receipt.receipt_number) ??
        asString(receipt.id) ??
        asString(receipt.receipt_id);
      if (!ext) continue;
      const id = stableId("receipt", params.tenantId, ext);
      const updated = asDate(receipt.updated_at) ?? asDate(receipt.created_at);
      if (updated && (!maxReceiptUpdated || updated > maxReceiptUpdated)) {
        maxReceiptUpdated = updated;
      }
      const total =
        asNumberString(
          (receipt.total_money as { amount?: unknown } | undefined)?.amount,
        ) ?? asNumberString(receipt.total_money);
      const payload = {
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        externalId: ext,
        receiptNumber: asString(receipt.receipt_number) ?? ext,
        storeExternalId: asString(receipt.store_id) ?? undefined,
        totalMoney: total ?? undefined,
        receiptDate: asDate(receipt.receipt_date) ?? asDate(receipt.created_at),
        raw: receipt,
        updatedAt: new Date(),
      };
      const existing = await db.query.mirroredReceipts.findFirst({
        where: and(
          eq(mirroredReceipts.tenantId, params.tenantId),
          eq(mirroredReceipts.externalId, ext),
        ),
      });
      if (!existing) {
        await db
          .insert(mirroredReceipts)
          .values({ id, ...payload, createdAt: new Date() });
      } else {
        await db
          .update(mirroredReceipts)
          .set(payload)
          .where(eq(mirroredReceipts.id, existing.id));
        // replace lines on update
        await db
          .delete(mirroredReceiptLines)
          .where(eq(mirroredReceiptLines.receiptId, existing.id));
      }
      stats.receipts += 1;

      const lineItems = Array.isArray(receipt.line_items)
        ? (receipt.line_items as Record<string, unknown>[])
        : [];
      for (const [idx, line] of lineItems.entries()) {
        const lineId = stableId("rline", params.tenantId, ext, String(idx));
        await db.insert(mirroredReceiptLines).values({
          id: lineId,
          tenantId: params.tenantId,
          receiptId: existing?.id ?? id,
          externalItemId: asString(line.item_id) ?? undefined,
          externalVariantId: asString(line.variant_id) ?? undefined,
          sku: asString(line.sku) ?? undefined,
          name: asString(line.item_name) ?? asString(line.name) ?? undefined,
          quantity: asNumberString(line.quantity) ?? undefined,
          price:
            asNumberString(
              (line.price as number | undefined) ??
                (line.total_money as { amount?: unknown } | undefined)?.amount,
            ) ?? undefined,
          raw: line,
        });
        stats.receiptLines += 1;
      }
    }
    await upsertCursor({
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      resource: "receipts",
      cursor: null,
      watermarkAt: maxReceiptUpdated ?? new Date(),
      status: "idle",
    });

    await db
      .update(posConnections)
      .set({
        lastSyncAt: new Date(),
        lastError: null,
        status: "connected",
        updatedAt: new Date(),
      })
      .where(eq(posConnections.id, params.connectionId));

    await db
      .update(syncRuns)
      .set({
        status: "completed",
        finishedAt: new Date(),
        stats,
      })
      .where(eq(syncRuns.id, runId));

    return {
      ok: true,
      stats,
      message:
        "Sync Loyverse → mirrors OK (endpoints oficiales). El chat debe leer solo Postgres.",
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "sync error";
    await db
      .update(syncRuns)
      .set({
        status: "failed",
        finishedAt: new Date(),
        error: message,
        stats,
      })
      .where(eq(syncRuns.id, runId));
    await db
      .update(posConnections)
      .set({ lastError: message, updatedAt: new Date() })
      .where(eq(posConnections.id, params.connectionId));
    throw err;
  }
}
