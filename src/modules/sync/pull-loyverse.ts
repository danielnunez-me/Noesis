import { createHash, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  mirroredCategories,
  mirroredCustomers,
  mirroredDiscounts,
  mirroredEmployees,
  mirroredInventoryLevels,
  mirroredItems,
  mirroredModifiers,
  mirroredPaymentTypes,
  mirroredPosDevices,
  mirroredReceiptLines,
  mirroredReceipts,
  mirroredShifts,
  mirroredSuppliers,
  mirroredTaxes,
  mirroredVariants,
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
import {
  asStringIdList,
  composeVariantName,
  isSoleDefaultVariantSet,
} from "./loyverse-item-shape";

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

function asBool(v: unknown): boolean | null {
  return typeof v === "boolean" ? v : null;
}

function asInt(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "string" && v.trim()) {
    const n = Number.parseInt(v, 10);
    return Number.isFinite(n) ? n : null;
  }
  return null;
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

async function resourceWatermark(
  connectionId: string,
  resource: string,
  kind: "backfill" | "incremental",
): Promise<string | undefined> {
  if (kind !== "incremental") return undefined;
  const db = getDb();
  const row = await db.query.syncCursors.findFirst({
    where: and(
      eq(syncCursors.connectionId, connectionId),
      eq(syncCursors.resource, resource),
    ),
  });
  return row?.watermarkAt ? row.watermarkAt.toISOString() : undefined;
}

function maxUpdated(
  rows: Record<string, unknown>[],
  fallback: Date | null,
): Date | null {
  let max = fallback;
  for (const row of rows) {
    const d = asDate(row.updated_at) ?? asDate(row.created_at);
    if (d && (!max || d > max)) max = d;
  }
  return max ?? new Date();
}

/**
 * Loyverse `show_deleted=true` can return multiple rows for the same id:
 * the live object (deleted_at null) plus historical tombstones. Last-write
 * without dedupe incorrectly soft-deletes live POS discounts/etc.
 * Prefer non-deleted; if all deleted, keep the newest updated_at.
 */
function pickCanonicalByExternalId(
  rows: Record<string, unknown>[],
): Record<string, unknown>[] {
  const best = new Map<string, Record<string, unknown>>();
  for (const row of rows) {
    const id = asString(row.id);
    if (!id) continue;
    const prev = best.get(id);
    if (!prev) {
      best.set(id, row);
      continue;
    }
    const prevDel = asDate(prev.deleted_at);
    const rowDel = asDate(row.deleted_at);
    if (prevDel && !rowDel) {
      best.set(id, row);
      continue;
    }
    if (!prevDel && rowDel) continue;
    const prevUp =
      asDate(prev.updated_at)?.getTime() ??
      asDate(prev.created_at)?.getTime() ??
      0;
    const rowUp =
      asDate(row.updated_at)?.getTime() ??
      asDate(row.created_at)?.getTime() ??
      0;
    if (rowUp >= prevUp) best.set(id, row);
  }
  return Array.from(best.values());
}

/** Skip older tombstones so they cannot overwrite an active mirror row. */
function shouldApplyRemoteVersion(params: {
  existingDeletedAt: Date | null | undefined;
  existingRawUpdatedAt: unknown;
  incoming: Record<string, unknown>;
}): boolean {
  const incomingDel = asDate(params.incoming.deleted_at);
  if (!incomingDel) return true;
  if (params.existingDeletedAt) return true;
  const existingUp = asDate(params.existingRawUpdatedAt);
  const incomingUp = asDate(params.incoming.updated_at);
  if (existingUp && incomingUp && incomingUp.getTime() < existingUp.getTime()) {
    return false;
  }
  return true;
}

/**
 * Pull official Loyverse resources into Postgres mirrors.
 * AI chat tools must read mirrors only — never call Loyverse in the hot path.
 * Endpoints: stores, categories, items(+variants), inventory, receipts,
 * employees, customers, suppliers, payment_types, taxes, shifts.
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
    categories: 0,
    items: 0,
    variants: 0,
    inventory: 0,
    receipts: 0,
    receiptLines: 0,
    employees: 0,
    customers: 0,
    suppliers: 0,
    paymentTypes: 0,
    taxes: 0,
    shifts: 0,
    discounts: 0,
    modifiers: 0,
    posDevices: 0,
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

    // --- stores ---
    {
      const { rows: storeRows, nextCursor: storeCursor } = await loyverseConnector.listAllPages(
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
        cursor: storeCursor,
        watermarkAt: new Date(),
        status: "idle",
      });
    }

    // --- categories (official list: limit/cursor/show_deleted — no updated_at_min) ---
    {
      const { rows: rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.categories,
        "categories",
      );
      for (const row of rows) {
        const ext = asString(row.id);
        if (!ext) continue;
        const id = stableId("cat", params.tenantId, ext);
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          name: asString(row.name) ?? undefined,
          color: asString(row.color) ?? undefined,
          deletedAt: asDate(row.deleted_at),
          raw: row,
          updatedAt: new Date(),
        };
        const existing = await db.query.mirroredCategories.findFirst({
          where: and(
            eq(mirroredCategories.tenantId, params.tenantId),
            eq(mirroredCategories.externalId, ext),
          ),
        });
        if (!existing) {
          await db
            .insert(mirroredCategories)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredCategories)
            .set(payload)
            .where(eq(mirroredCategories.id, existing.id));
        }
        stats.categories += 1;
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "categories",
        cursor: cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- items (+ nested variants) ---
    {
      const updatedAtMin = await resourceWatermark(
        params.connectionId,
        "items",
        kind,
      );
      const { rows: itemRows, nextCursor: itemCursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.items,
        "items",
        updatedAtMin ? { updated_at_min: updatedAtMin } : undefined,
        { maxPages: 80 },
      );
      for (const item of itemRows) {
        const ext = asString(item.id);
        if (!ext) continue;
        const id = stableId("item", params.tenantId, ext);
        const name = asString(item.item_name) ?? asString(item.name);
        const variants = Array.isArray(item.variants)
          ? (item.variants as Record<string, unknown>[])
          : [];
        const shapedVariants = variants.map((v) => ({
          option1Value: asString(v.option1_value),
          option2Value: asString(v.option2_value),
          option3Value: asString(v.option3_value),
          sku: asString(v.sku),
          barcode: asString(v.barcode),
          price: asNumberString(v.default_price) ?? asNumberString(v.price),
          cost: asNumberString(v.cost),
          raw: v,
        }));
        const soleDefault = isSoleDefaultVariantSet(shapedVariants);
        const sole = soleDefault ? shapedVariants[0] : null;

        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          name: name ?? undefined,
          description: asString(item.description) ?? undefined,
          categoryExternalId: asString(item.category_id) ?? undefined,
          trackStock: asBool(item.track_stock) ?? undefined,
          // Promote sole default variant onto the item (not a real sub-variant).
          sku: sole?.sku ?? null,
          barcode: sole?.barcode ?? null,
          price: sole?.price ?? null,
          cost: sole?.cost ?? null,
          option1Name: asString(item.option1_name) ?? null,
          option2Name: asString(item.option2_name) ?? null,
          option3Name: asString(item.option3_name) ?? null,
          taxExternalIds: asStringIdList(item.tax_ids),
          modifierExternalIds: asStringIdList(item.modifier_ids),
          deletedAt: asDate(item.deleted_at),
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
          await db
            .insert(mirroredItems)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredItems)
            .set(payload)
            .where(eq(mirroredItems.id, existing.id));
        }
        stats.items += 1;

        // Always mirror variants for inventory FK; sole defaults are collapsed
        // at read/UI time and promoted onto the item row above.
        for (const v of variants) {
          const vExt = asString(v.variant_id) ?? asString(v.id);
          if (!vExt) continue;
          const vid = stableId("variant", params.tenantId, vExt);
          const option1Value = asString(v.option1_value) ?? undefined;
          const option2Value = asString(v.option2_value) ?? undefined;
          const option3Value = asString(v.option3_value) ?? undefined;
          const sku = asString(v.sku) ?? undefined;
          const vPayload = {
            tenantId: params.tenantId,
            connectionId: params.connectionId,
            externalId: vExt,
            itemExternalId: asString(v.item_id) ?? ext,
            name: composeVariantName(name, {
              option1Value,
              option2Value,
              option3Value,
              sku,
            }),
            sku,
            barcode: asString(v.barcode) ?? undefined,
            price: asNumberString(v.default_price) ?? asNumberString(v.price),
            cost: asNumberString(v.cost),
            option1Value,
            option2Value,
            option3Value,
            deletedAt: asDate(v.deleted_at),
            raw: v,
            updatedAt: new Date(),
          };
          const vExisting = await db.query.mirroredVariants.findFirst({
            where: and(
              eq(mirroredVariants.tenantId, params.tenantId),
              eq(mirroredVariants.externalId, vExt),
            ),
          });
          if (!vExisting) {
            await db
              .insert(mirroredVariants)
              .values({ id: vid, ...vPayload, createdAt: new Date() });
          } else {
            await db
              .update(mirroredVariants)
              .set(vPayload)
              .where(eq(mirroredVariants.id, vExisting.id));
          }
          stats.variants += 1;
        }
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "items",
        cursor: itemCursor,
        watermarkAt: maxUpdated(itemRows, null),
        status: "idle",
      });
    }

    // --- variants endpoint (official /variants) for completeness ---
    {
      const updatedAtMin = await resourceWatermark(
        params.connectionId,
        "variants",
        kind,
      );
      const { rows: rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.variants,
        "variants",
        updatedAtMin ? { updated_at_min: updatedAtMin } : undefined,
      );
      for (const v of rows) {
        const vExt = asString(v.variant_id) ?? asString(v.id);
        if (!vExt) continue;
        const vid = stableId("variant", params.tenantId, vExt);
        const option1Value = asString(v.option1_value) ?? undefined;
        const option2Value = asString(v.option2_value) ?? undefined;
        const option3Value = asString(v.option3_value) ?? undefined;
        const sku = asString(v.sku) ?? undefined;
        const vPayload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: vExt,
          itemExternalId: asString(v.item_id) ?? undefined,
          name: composeVariantName(null, {
            option1Value,
            option2Value,
            option3Value,
            sku,
          }),
          sku,
          barcode: asString(v.barcode) ?? undefined,
          price: asNumberString(v.default_price) ?? asNumberString(v.price),
          cost: asNumberString(v.cost),
          option1Value,
          option2Value,
          option3Value,
          deletedAt: asDate(v.deleted_at),
          raw: v,
          updatedAt: new Date(),
        };
        const vExisting = await db.query.mirroredVariants.findFirst({
          where: and(
            eq(mirroredVariants.tenantId, params.tenantId),
            eq(mirroredVariants.externalId, vExt),
          ),
        });
        if (!vExisting) {
          await db
            .insert(mirroredVariants)
            .values({ id: vid, ...vPayload, createdAt: new Date() });
          stats.variants += 1;
        } else {
          await db
            .update(mirroredVariants)
            .set(vPayload)
            .where(eq(mirroredVariants.id, vExisting.id));
          stats.variants += 1;
        }
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "variants",
        cursor: cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- inventory ---
    {
      const updatedAtMin = await resourceWatermark(
        params.connectionId,
        "inventory",
        kind,
      );
      const { rows: invRows, nextCursor: invCursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.inventory,
        "inventory_levels",
        updatedAtMin ? { updated_at_min: updatedAtMin } : undefined,
        { maxPages: 40 },
      );
      for (const lvl of invRows) {
        const variantId = asString(lvl.variant_id);
        const storeId = asString(lvl.store_id);
        if (!variantId || !storeId) continue;
        const id = stableId("inv", params.tenantId, variantId, storeId);
        const inStock = asInt(lvl.in_stock);
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          variantExternalId: variantId,
          storeExternalId: storeId,
          inStock,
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
        cursor: invCursor,
        watermarkAt: maxUpdated(invRows, null),
        status: "idle",
      });
    }

    // --- employees ---
    {
      const updatedAtMin = await resourceWatermark(
        params.connectionId,
        "employees",
        kind,
      );
      const { rows: rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.employees,
        "employees",
        updatedAtMin ? { updated_at_min: updatedAtMin } : undefined,
      );
      for (const row of rows) {
        const ext = asString(row.id);
        if (!ext) continue;
        const id = stableId("emp", params.tenantId, ext);
        const storeIds = Array.isArray(row.stores)
          ? (row.stores as unknown[]).filter(
              (s): s is string => typeof s === "string",
            )
          : [];
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          name: asString(row.name) ?? undefined,
          email: asString(row.email) ?? undefined,
          phoneNumber: asString(row.phone_number) ?? undefined,
          isOwner: asBool(row.is_owner) ?? undefined,
          storeExternalIds: storeIds,
          deletedAt: asDate(row.deleted_at),
          raw: row,
          updatedAt: new Date(),
        };
        const existing = await db.query.mirroredEmployees.findFirst({
          where: and(
            eq(mirroredEmployees.tenantId, params.tenantId),
            eq(mirroredEmployees.externalId, ext),
          ),
        });
        if (!existing) {
          await db
            .insert(mirroredEmployees)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredEmployees)
            .set(payload)
            .where(eq(mirroredEmployees.id, existing.id));
        }
        stats.employees += 1;
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "employees",
        cursor: cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- customers ---
    {
      const updatedAtMin = await resourceWatermark(
        params.connectionId,
        "customers",
        kind,
      );
      const { rows: rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.customers,
        "customers",
        updatedAtMin ? { updated_at_min: updatedAtMin } : undefined,
        { maxPages: 40 },
      );
      for (const row of rows) {
        const ext = asString(row.id);
        if (!ext) continue;
        const id = stableId("cust", params.tenantId, ext);
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          name: asString(row.name) ?? undefined,
          email: asString(row.email) ?? undefined,
          phoneNumber: asString(row.phone_number) ?? undefined,
          address: asString(row.address) ?? undefined,
          city: asString(row.city) ?? undefined,
          region: asString(row.region) ?? undefined,
          postalCode: asString(row.postal_code) ?? undefined,
          countryCode: asString(row.country_code) ?? undefined,
          customerCode: asString(row.customer_code) ?? undefined,
          note: asString(row.note) ?? undefined,
          firstVisit: asDate(row.first_visit),
          lastVisit: asDate(row.last_visit),
          totalVisits: asInt(row.total_visits),
          totalSpent: asNumberString(row.total_spent) ?? undefined,
          totalPoints: asNumberString(row.total_points) ?? undefined,
          deletedAt: asDate(row.deleted_at),
          permanentDeletionAt: asDate(row.permanent_deletion_at),
          raw: row,
          updatedAt: new Date(),
        };
        const existing = await db.query.mirroredCustomers.findFirst({
          where: and(
            eq(mirroredCustomers.tenantId, params.tenantId),
            eq(mirroredCustomers.externalId, ext),
          ),
        });
        if (!existing) {
          await db
            .insert(mirroredCustomers)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredCustomers)
            .set(payload)
            .where(eq(mirroredCustomers.id, existing.id));
        }
        stats.customers += 1;
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "customers",
        cursor: cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- suppliers ---
    {
      const updatedAtMin = await resourceWatermark(
        params.connectionId,
        "suppliers",
        kind,
      );
      const { rows: rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.suppliers,
        "suppliers",
        updatedAtMin ? { updated_at_min: updatedAtMin } : undefined,
      );
      for (const row of rows) {
        const ext = asString(row.id);
        if (!ext) continue;
        const id = stableId("sup", params.tenantId, ext);
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          name: asString(row.name) ?? undefined,
          contact: asString(row.contact) ?? undefined,
          email: asString(row.email) ?? undefined,
          phoneNumber: asString(row.phone_number) ?? undefined,
          website: asString(row.website) ?? undefined,
          address1: asString(row.address_1) ?? undefined,
          address2: asString(row.address_2) ?? undefined,
          city: asString(row.city) ?? undefined,
          region: asString(row.region) ?? undefined,
          postalCode: asString(row.postal_code) ?? undefined,
          countryCode: asString(row.country_code) ?? undefined,
          note: asString(row.note) ?? undefined,
          deletedAt: asDate(row.deleted_at),
          raw: row,
          updatedAt: new Date(),
        };
        const existing = await db.query.mirroredSuppliers.findFirst({
          where: and(
            eq(mirroredSuppliers.tenantId, params.tenantId),
            eq(mirroredSuppliers.externalId, ext),
          ),
        });
        if (!existing) {
          await db
            .insert(mirroredSuppliers)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredSuppliers)
            .set(payload)
            .where(eq(mirroredSuppliers.id, existing.id));
        }
        stats.suppliers += 1;
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "suppliers",
        cursor: cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- payment_types ---
    {
      const updatedAtMin = await resourceWatermark(
        params.connectionId,
        "payment_types",
        kind,
      );
      const { rows: rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.paymentTypes,
        "payment_types",
        updatedAtMin ? { updated_at_min: updatedAtMin } : undefined,
      );
      for (const row of rows) {
        const ext = asString(row.id);
        if (!ext) continue;
        const id = stableId("pay", params.tenantId, ext);
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          name: asString(row.name) ?? undefined,
          type: asString(row.type) ?? undefined,
          deletedAt: asDate(row.deleted_at),
          raw: row,
          updatedAt: new Date(),
        };
        const existing = await db.query.mirroredPaymentTypes.findFirst({
          where: and(
            eq(mirroredPaymentTypes.tenantId, params.tenantId),
            eq(mirroredPaymentTypes.externalId, ext),
          ),
        });
        if (!existing) {
          await db
            .insert(mirroredPaymentTypes)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredPaymentTypes)
            .set(payload)
            .where(eq(mirroredPaymentTypes.id, existing.id));
        }
        stats.paymentTypes += 1;
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "payment_types",
        cursor: cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- taxes ---
    {
      const updatedAtMin = await resourceWatermark(
        params.connectionId,
        "taxes",
        kind,
      );
      const { rows: rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.taxes,
        "taxes",
        updatedAtMin ? { updated_at_min: updatedAtMin } : undefined,
      );
      for (const row of rows) {
        const ext = asString(row.id);
        if (!ext) continue;
        const id = stableId("tax", params.tenantId, ext);
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          name: asString(row.name) ?? undefined,
          type: asString(row.type) ?? undefined,
          rate: asNumberString(row.rate) ?? undefined,
          deletedAt: asDate(row.deleted_at),
          raw: row,
          updatedAt: new Date(),
        };
        const existing = await db.query.mirroredTaxes.findFirst({
          where: and(
            eq(mirroredTaxes.tenantId, params.tenantId),
            eq(mirroredTaxes.externalId, ext),
          ),
        });
        if (!existing) {
          await db
            .insert(mirroredTaxes)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredTaxes)
            .set(payload)
            .where(eq(mirroredTaxes.id, existing.id));
        }
        stats.taxes += 1;
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "taxes",
        cursor: cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- shifts (always resume from watermark when present — avoid re-pull) ---
    {
      const cursorRow = await db.query.syncCursors.findFirst({
        where: and(
          eq(syncCursors.connectionId, params.connectionId),
          eq(syncCursors.resource, "shifts"),
        ),
      });
      const updatedAtMin =
        cursorRow?.watermarkAt?.toISOString() ??
        (await resourceWatermark(params.connectionId, "shifts", kind));
      const { rows: rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.shifts,
        "shifts",
        updatedAtMin
          ? { created_at_min: updatedAtMin }
          : {
              created_at_min: new Date(
                Date.now() - 30 * 24 * 60 * 60 * 1000,
              ).toISOString(),
            },
        { maxPages: updatedAtMin ? 40 : 8 },
      );
      for (const row of rows) {
        const ext = asString(row.id);
        if (!ext) continue;
        const id = stableId("shift", params.tenantId, ext);
        const openedBy =
          asString(row.opened_by_employee) ?? asString(row.employee_id);
        const asJsonArray = (v: unknown): Record<string, unknown>[] =>
          Array.isArray(v)
            ? (v as unknown[]).filter(
                (x): x is Record<string, unknown> =>
                  Boolean(x) && typeof x === "object" && !Array.isArray(x),
              )
            : [];
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          storeExternalId: asString(row.store_id) ?? undefined,
          posDeviceExternalId: asString(row.pos_device_id) ?? undefined,
          employeeExternalId: openedBy ?? undefined,
          openedByEmployeeExternalId: openedBy ?? undefined,
          closedByEmployeeExternalId:
            asString(row.closed_by_employee) ?? undefined,
          openedAt: asDate(row.opened_at) ?? asDate(row.created_at),
          closedAt: asDate(row.closed_at),
          startingCash: asNumberString(row.starting_cash) ?? undefined,
          cashPayments: asNumberString(row.cash_payments) ?? undefined,
          cashRefunds: asNumberString(row.cash_refunds) ?? undefined,
          paidIn: asNumberString(row.paid_in) ?? undefined,
          paidOut: asNumberString(row.paid_out) ?? undefined,
          expectedCash: asNumberString(row.expected_cash) ?? undefined,
          actualCash: asNumberString(row.actual_cash) ?? undefined,
          grossSales: asNumberString(row.gross_sales) ?? undefined,
          refunds: asNumberString(row.refunds) ?? undefined,
          discounts: asNumberString(row.discounts) ?? undefined,
          netSales: asNumberString(row.net_sales) ?? undefined,
          tip: asNumberString(row.tip) ?? undefined,
          surcharge: asNumberString(row.surcharge) ?? undefined,
          taxes: asJsonArray(row.taxes),
          payments: asJsonArray(row.payments),
          cashMovements: asJsonArray(row.cash_movements),
          raw: row,
          updatedAt: new Date(),
        };
        const existing = await db.query.mirroredShifts.findFirst({
          where: and(
            eq(mirroredShifts.tenantId, params.tenantId),
            eq(mirroredShifts.externalId, ext),
          ),
        });
        if (!existing) {
          await db
            .insert(mirroredShifts)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredShifts)
            .set(payload)
            .where(eq(mirroredShifts.id, existing.id));
        }
        stats.shifts += 1;
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "shifts",
        cursor: cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- discounts (official /discounts) ---
    {
      const updatedAtMin = await resourceWatermark(
        params.connectionId,
        "discounts",
        kind,
      );
      const { rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.discounts,
        "discounts",
        updatedAtMin
          ? { updated_at_min: updatedAtMin, show_deleted: "true" }
          : { show_deleted: "true" },
      );
      const canonicalDiscounts = pickCanonicalByExternalId(rows);
      for (const row of canonicalDiscounts) {
        const ext = asString(row.id);
        if (!ext) continue;
        const id = stableId("discount", params.tenantId, ext);
        const existing = await db.query.mirroredDiscounts.findFirst({
          where: and(
            eq(mirroredDiscounts.tenantId, params.tenantId),
            eq(mirroredDiscounts.externalId, ext),
          ),
        });
        if (
          existing &&
          !shouldApplyRemoteVersion({
            existingDeletedAt: existing.deletedAt,
            existingRawUpdatedAt:
              existing.raw &&
              typeof existing.raw === "object" &&
              !Array.isArray(existing.raw)
                ? (existing.raw as Record<string, unknown>).updated_at
                : null,
            incoming: row,
          })
        ) {
          continue;
        }
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          name: asString(row.name) ?? undefined,
          type: asString(row.type) ?? undefined,
          discountAmount: asNumberString(row.discount_amount) ?? undefined,
          discountPercent: asNumberString(row.discount_percent) ?? undefined,
          restrictedAccess: asBool(row.restricted_access) ?? undefined,
          storeExternalIds: Array.isArray(row.stores)
            ? (row.stores as string[])
            : [],
          deletedAt: asDate(row.deleted_at),
          raw: row,
          updatedAt: new Date(),
        };
        if (!existing) {
          await db
            .insert(mirroredDiscounts)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredDiscounts)
            .set(payload)
            .where(eq(mirroredDiscounts.id, existing.id));
        }
        stats.discounts += 1;
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "discounts",
        cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- modifiers (official /modifiers) ---
    {
      const updatedAtMin = await resourceWatermark(
        params.connectionId,
        "modifiers",
        kind,
      );
      const { rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.modifiers,
        "modifiers",
        updatedAtMin
          ? { updated_at_min: updatedAtMin, show_deleted: "true" }
          : { show_deleted: "true" },
      );
      const canonicalModifiers = pickCanonicalByExternalId(rows);
      for (const row of canonicalModifiers) {
        const ext = asString(row.id);
        if (!ext) continue;
        const id = stableId("mod", params.tenantId, ext);
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          name: asString(row.name) ?? undefined,
          position: asInt(row.position) ?? undefined,
          storeExternalIds: Array.isArray(row.stores)
            ? (row.stores as string[])
            : [],
          deletedAt: asDate(row.deleted_at),
          raw: row,
          updatedAt: new Date(),
        };
        const existing = await db.query.mirroredModifiers.findFirst({
          where: and(
            eq(mirroredModifiers.tenantId, params.tenantId),
            eq(mirroredModifiers.externalId, ext),
          ),
        });
        if (!existing) {
          await db
            .insert(mirroredModifiers)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredModifiers)
            .set(payload)
            .where(eq(mirroredModifiers.id, existing.id));
        }
        stats.modifiers += 1;
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "modifiers",
        cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- POS devices (official /pos_devices) ---
    {
      const { rows, nextCursor: cursor } = await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.posDevices,
        "pos_devices",
        { show_deleted: "true" },
      );
      const canonicalPosDevices = pickCanonicalByExternalId(rows);
      for (const row of canonicalPosDevices) {
        const ext = asString(row.id);
        if (!ext) continue;
        const id = stableId("posdev", params.tenantId, ext);
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          name: asString(row.name) ?? undefined,
          storeExternalId: asString(row.store_id) ?? undefined,
          deletedAt: asDate(row.deleted_at),
          raw: row,
          updatedAt: new Date(),
        };
        const existing = await db.query.mirroredPosDevices.findFirst({
          where: and(
            eq(mirroredPosDevices.tenantId, params.tenantId),
            eq(mirroredPosDevices.externalId, ext),
          ),
        });
        if (!existing) {
          await db
            .insert(mirroredPosDevices)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredPosDevices)
            .set(payload)
            .where(eq(mirroredPosDevices.id, existing.id));
        }
        stats.posDevices += 1;
      }
      await upsertCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "pos_devices",
        cursor,
        watermarkAt: maxUpdated(rows, null),
        status: "idle",
      });
    }

    // --- receipts (always resume from watermark when present) ---
    {
      const receiptCursorRow = await db.query.syncCursors.findFirst({
        where: and(
          eq(syncCursors.connectionId, params.connectionId),
          eq(syncCursors.resource, "receipts"),
        ),
      });
      const updatedAtMin = receiptCursorRow?.watermarkAt
        ? receiptCursorRow.watermarkAt.toISOString()
        : undefined;
      let maxReceiptUpdated: Date | null =
        receiptCursorRow?.watermarkAt ?? null;
      const receiptQuery: Record<string, string | undefined> = updatedAtMin
        ? { updated_at_min: updatedAtMin }
        : {
            created_at_min: new Date(
              Date.now() - 30 * 24 * 60 * 60 * 1000,
            ).toISOString(),
          };
      const { rows: receiptRows, nextCursor: receiptNextCursor } =
        await loyverseConnector.listAllPages(
        accessToken,
        LOYVERSE_PATHS.receipts,
        "receipts",
        receiptQuery,
        { maxPages: updatedAtMin ? 80 : 40 },
      );
      for (const receipt of receiptRows) {
        const ext =
          asString(receipt.receipt_number) ??
          asString(receipt.id) ??
          asString(receipt.receipt_id);
        if (!ext) continue;
        const id = stableId("receipt", params.tenantId, ext);
        const updated =
          asDate(receipt.updated_at) ?? asDate(receipt.created_at);
        if (updated && (!maxReceiptUpdated || updated > maxReceiptUpdated)) {
          maxReceiptUpdated = updated;
        }
        const total =
          asNumberString(
            (receipt.total_money as { amount?: unknown } | undefined)?.amount,
          ) ?? asNumberString(receipt.total_money);
        const asJsonArray = (v: unknown): Record<string, unknown>[] =>
          Array.isArray(v)
            ? (v as unknown[]).filter(
                (x): x is Record<string, unknown> =>
                  Boolean(x) && typeof x === "object" && !Array.isArray(x),
              )
            : [];
        const payload = {
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          receiptNumber: asString(receipt.receipt_number) ?? ext,
          note: asString(receipt.note) ?? undefined,
          receiptType: asString(receipt.receipt_type) ?? undefined,
          refundFor: asString(receipt.refund_for) ?? undefined,
          orderName: asString(receipt.order) ?? undefined,
          storeExternalId: asString(receipt.store_id) ?? undefined,
          customerExternalId: asString(receipt.customer_id) ?? undefined,
          employeeExternalId: asString(receipt.employee_id) ?? undefined,
          posDeviceExternalId: asString(receipt.pos_device_id) ?? undefined,
          source: asString(receipt.source) ?? undefined,
          diningOption: asString(receipt.dining_option) ?? undefined,
          totalMoney: total ?? undefined,
          totalTax: asNumberString(receipt.total_tax) ?? undefined,
          totalDiscount: asNumberString(receipt.total_discount) ?? undefined,
          tip: asNumberString(receipt.tip) ?? undefined,
          surcharge: asNumberString(receipt.surcharge) ?? undefined,
          pointsEarned: asNumberString(receipt.points_earned) ?? undefined,
          pointsDeducted: asNumberString(receipt.points_deducted) ?? undefined,
          pointsBalance: asNumberString(receipt.points_balance) ?? undefined,
          receiptDate:
            asDate(receipt.receipt_date) ?? asDate(receipt.created_at),
          cancelledAt: asDate(receipt.cancelled_at),
          payments: asJsonArray(receipt.payments),
          totalDiscounts: asJsonArray(receipt.total_discounts),
          totalTaxes: asJsonArray(receipt.total_taxes),
          raw: receipt,
          updatedAt: new Date(),
        };
        const existing = await db.query.mirroredReceipts.findFirst({
          where: and(
            eq(mirroredReceipts.tenantId, params.tenantId),
            eq(mirroredReceipts.externalId, ext),
          ),
        });
        const remoteStamp =
          asString(receipt.updated_at) ?? asString(receipt.created_at);
        const existingStamp =
          existing?.raw &&
          typeof existing.raw === "object" &&
          !Array.isArray(existing.raw)
            ? asString(
                (existing.raw as Record<string, unknown>).updated_at,
              ) ??
              asString((existing.raw as Record<string, unknown>).created_at)
            : null;
        if (existing && remoteStamp && existingStamp === remoteStamp) {
          continue;
        }
        if (!existing) {
          await db
            .insert(mirroredReceipts)
            .values({ id, ...payload, createdAt: new Date() });
        } else {
          await db
            .update(mirroredReceipts)
            .set(payload)
            .where(eq(mirroredReceipts.id, existing.id));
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
                  (line.total_money as { amount?: unknown } | undefined)
                    ?.amount,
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
        cursor: receiptNextCursor,
        watermarkAt: maxReceiptUpdated ?? new Date(),
        status: "idle",
      });
    }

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
