import { createHash, randomUUID } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  mirroredReceiptLines,
  mirroredReceipts,
  mirroredShifts,
  posConnections,
  syncRuns,
} from "@/lib/db/schema";
import { decryptToken } from "@/lib/crypto/tokens";
import {
  LOYVERSE_PATHS,
  loyverseConnector,
} from "@/modules/integrations/loyverse";
import { isLoyversePatConfigured, env } from "@/lib/env";

/** Default historical window start (UTC) for merchant backfills. */
export const LOYVERSE_HISTORY_DEFAULT_SINCE = "2026-01-01T00:00:00.000Z";

export type HistoryResource = "shifts" | "receipts";

export type HistoryProgress = {
  resource: HistoryResource | "all";
  phase: "start" | "page" | "done" | "error";
  page?: number;
  upserted?: number;
  lines?: number;
  message: string;
};

export type HistoryPullResult = {
  ok: boolean;
  message: string;
  since: string;
  stats: {
    shifts: number;
    shiftPages: number;
    receipts: number;
    receiptPages: number;
    receiptLines: number;
  };
};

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

function asJsonArray(v: unknown): Record<string, unknown>[] {
  return Array.isArray(v)
    ? (v as unknown[]).filter(
        (x): x is Record<string, unknown> =>
          Boolean(x) && typeof x === "object" && !Array.isArray(x),
      )
    : [];
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

async function resolveAccessToken(connectionId: string): Promise<string> {
  const db = getDb();
  const conn = await db.query.posConnections.findFirst({
    where: eq(posConnections.id, connectionId),
  });
  if (!conn) throw new Error("Conexión POS no encontrada");
  if (conn.accessTokenEnc) {
    return decryptToken(conn.accessTokenEnc);
  }
  if (isLoyversePatConfigured() && env.loyverse.accessToken) {
    return env.loyverse.accessToken;
  }
  throw new Error("Sin access token Loyverse (OAuth o PAT)");
}

function mapShiftRow(
  tenantId: string,
  connectionId: string,
  row: Record<string, unknown>,
) {
  const ext = asString(row.id);
  if (!ext) return null;
  const openedBy =
    asString(row.opened_by_employee) ?? asString(row.employee_id);
  return {
    id: stableId("shift", tenantId, ext),
    tenantId,
    connectionId,
    externalId: ext,
    storeExternalId: asString(row.store_id) ?? null,
    posDeviceExternalId: asString(row.pos_device_id) ?? null,
    employeeExternalId: openedBy ?? null,
    openedByEmployeeExternalId: openedBy ?? null,
    closedByEmployeeExternalId: asString(row.closed_by_employee) ?? null,
    openedAt: asDate(row.opened_at) ?? asDate(row.created_at),
    closedAt: asDate(row.closed_at),
    startingCash: asNumberString(row.starting_cash),
    cashPayments: asNumberString(row.cash_payments),
    cashRefunds: asNumberString(row.cash_refunds),
    paidIn: asNumberString(row.paid_in),
    paidOut: asNumberString(row.paid_out),
    expectedCash: asNumberString(row.expected_cash),
    actualCash: asNumberString(row.actual_cash),
    grossSales: asNumberString(row.gross_sales),
    refunds: asNumberString(row.refunds),
    discounts: asNumberString(row.discounts),
    netSales: asNumberString(row.net_sales),
    tip: asNumberString(row.tip),
    surcharge: asNumberString(row.surcharge),
    taxes: asJsonArray(row.taxes),
    payments: asJsonArray(row.payments),
    cashMovements: asJsonArray(row.cash_movements),
    raw: row,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
}

function mapReceiptRow(
  tenantId: string,
  connectionId: string,
  receipt: Record<string, unknown>,
) {
  const ext =
    asString(receipt.receipt_number) ??
    asString(receipt.id) ??
    asString(receipt.receipt_id);
  if (!ext) return null;
  const total =
    asNumberString(
      (receipt.total_money as { amount?: unknown } | undefined)?.amount,
    ) ?? asNumberString(receipt.total_money);
  return {
    id: stableId("receipt", tenantId, ext),
    tenantId,
    connectionId,
    externalId: ext,
    receiptNumber: asString(receipt.receipt_number) ?? ext,
    note: asString(receipt.note) ?? null,
    receiptType: asString(receipt.receipt_type) ?? null,
    refundFor: asString(receipt.refund_for) ?? null,
    orderName: asString(receipt.order) ?? null,
    storeExternalId: asString(receipt.store_id) ?? null,
    customerExternalId: asString(receipt.customer_id) ?? null,
    employeeExternalId: asString(receipt.employee_id) ?? null,
    posDeviceExternalId: asString(receipt.pos_device_id) ?? null,
    source: asString(receipt.source) ?? null,
    diningOption: asString(receipt.dining_option) ?? null,
    totalMoney: total,
    totalTax: asNumberString(receipt.total_tax),
    totalDiscount: asNumberString(receipt.total_discount),
    tip: asNumberString(receipt.tip),
    surcharge: asNumberString(receipt.surcharge),
    pointsEarned: asNumberString(receipt.points_earned),
    pointsDeducted: asNumberString(receipt.points_deducted),
    pointsBalance: asNumberString(receipt.points_balance),
    receiptDate: asDate(receipt.receipt_date) ?? asDate(receipt.created_at),
    cancelledAt: asDate(receipt.cancelled_at),
    payments: asJsonArray(receipt.payments),
    totalDiscounts: asJsonArray(receipt.total_discounts),
    totalTaxes: asJsonArray(receipt.total_taxes),
    raw: receipt,
    createdAt: new Date(),
    updatedAt: new Date(),
    _lineItems: Array.isArray(receipt.line_items)
      ? (receipt.line_items as Record<string, unknown>[])
      : [],
  };
}

/**
 * Reusable historical sync for Shifts + Receipts (official GET only).
 * Streams cursor pages (limit=250), batch-upserts into Postgres mirrors,
 * pauses between pages, retries on HTTP 429.
 */
export async function pullLoyverseHistory(params: {
  tenantId: string;
  connectionId: string;
  /** ISO start; default 2026-01-01 UTC. */
  since?: string;
  resources?: HistoryResource[];
  maxPages?: number;
  onProgress?: (p: HistoryProgress) => void | Promise<void>;
}): Promise<HistoryPullResult> {
  const since = params.since ?? LOYVERSE_HISTORY_DEFAULT_SINCE;
  const resources = params.resources?.length
    ? params.resources
    : (["shifts", "receipts"] as HistoryResource[]);
  const maxPages = params.maxPages ?? 500;
  const emit = async (p: HistoryProgress) => {
    await params.onProgress?.(p);
  };

  const db = getDb();
  const runId = randomUUID();
  await db.insert(syncRuns).values({
    id: runId,
    tenantId: params.tenantId,
    connectionId: params.connectionId,
    kind: "historical",
    status: "running",
    startedAt: new Date(),
  });

  const stats = {
    shifts: 0,
    shiftPages: 0,
    receipts: 0,
    receiptPages: 0,
    receiptLines: 0,
  };

  try {
    const accessToken = await resolveAccessToken(params.connectionId);
    await emit({
      resource: "all",
      phase: "start",
      message: `Sincronización histórica desde ${since} · ${resources.join(", ")}`,
    });

    if (resources.includes("shifts")) {
      await emit({
        resource: "shifts",
        phase: "start",
        message: "Descargando turnos (GET /shifts)…",
      });
      const pageResult = await loyverseConnector.forEachPage(
        accessToken,
        LOYVERSE_PATHS.shifts,
        "shifts",
        { created_at_min: since },
        {
          maxPages,
          pageDelayMs: 250,
          onPage: async (rows, meta) => {
            stats.shiftPages = meta.page;
            const mapped = rows
              .map((r) => mapShiftRow(params.tenantId, params.connectionId, r))
              .filter(Boolean) as NonNullable<ReturnType<typeof mapShiftRow>>[];
            for (const batch of chunk(mapped, 100)) {
              if (!batch.length) continue;
              await db
                .insert(mirroredShifts)
                .values(batch)
                .onConflictDoUpdate({
                  target: [
                    mirroredShifts.tenantId,
                    mirroredShifts.externalId,
                  ],
                  set: {
                    storeExternalId: sql`excluded.store_external_id`,
                    posDeviceExternalId: sql`excluded.pos_device_external_id`,
                    employeeExternalId: sql`excluded.employee_external_id`,
                    openedByEmployeeExternalId: sql`excluded.opened_by_employee_external_id`,
                    closedByEmployeeExternalId: sql`excluded.closed_by_employee_external_id`,
                    openedAt: sql`excluded.opened_at`,
                    closedAt: sql`excluded.closed_at`,
                    startingCash: sql`excluded.starting_cash`,
                    cashPayments: sql`excluded.cash_payments`,
                    cashRefunds: sql`excluded.cash_refunds`,
                    paidIn: sql`excluded.paid_in`,
                    paidOut: sql`excluded.paid_out`,
                    expectedCash: sql`excluded.expected_cash`,
                    actualCash: sql`excluded.actual_cash`,
                    grossSales: sql`excluded.gross_sales`,
                    refunds: sql`excluded.refunds`,
                    discounts: sql`excluded.discounts`,
                    netSales: sql`excluded.net_sales`,
                    tip: sql`excluded.tip`,
                    surcharge: sql`excluded.surcharge`,
                    taxes: sql`excluded.taxes`,
                    payments: sql`excluded.payments`,
                    cashMovements: sql`excluded.cash_movements`,
                    raw: sql`excluded.raw`,
                    connectionId: sql`excluded.connection_id`,
                    updatedAt: sql`excluded.updated_at`,
                  },
                });
              stats.shifts += batch.length;
            }
            await emit({
              resource: "shifts",
              phase: "page",
              page: meta.page,
              upserted: stats.shifts,
              message: `Turnos · página ${meta.page} · ${stats.shifts} upserts`,
            });
          },
        },
      );
      stats.shiftPages = pageResult.pages;
      await emit({
        resource: "shifts",
        phase: "done",
        upserted: stats.shifts,
        message: `Turnos listos: ${stats.shifts} en ${stats.shiftPages} páginas`,
      });
    }

    if (resources.includes("receipts")) {
      await emit({
        resource: "receipts",
        phase: "start",
        message: "Descargando recibos (GET /receipts)…",
      });
      const pageResult = await loyverseConnector.forEachPage(
        accessToken,
        LOYVERSE_PATHS.receipts,
        "receipts",
        { created_at_min: since },
        {
          maxPages,
          pageDelayMs: 300,
          onPage: async (rows, meta) => {
            stats.receiptPages = meta.page;
            const mapped = rows
              .map((r) =>
                mapReceiptRow(params.tenantId, params.connectionId, r),
              )
              .filter(Boolean) as NonNullable<
              ReturnType<typeof mapReceiptRow>
            >[];

            const receiptValues = mapped.map(
              // eslint-disable-next-line @typescript-eslint/no-unused-vars
              ({ _lineItems, ...rest }) => rest,
            );
            for (const batch of chunk(receiptValues, 50)) {
              if (!batch.length) continue;
              await db
                .insert(mirroredReceipts)
                .values(batch)
                .onConflictDoUpdate({
                  target: [
                    mirroredReceipts.tenantId,
                    mirroredReceipts.externalId,
                  ],
                  set: {
                    receiptNumber: sql`excluded.receipt_number`,
                    note: sql`excluded.note`,
                    receiptType: sql`excluded.receipt_type`,
                    refundFor: sql`excluded.refund_for`,
                    orderName: sql`excluded.order_name`,
                    storeExternalId: sql`excluded.store_external_id`,
                    customerExternalId: sql`excluded.customer_external_id`,
                    employeeExternalId: sql`excluded.employee_external_id`,
                    posDeviceExternalId: sql`excluded.pos_device_external_id`,
                    source: sql`excluded.source`,
                    diningOption: sql`excluded.dining_option`,
                    totalMoney: sql`excluded.total_money`,
                    totalTax: sql`excluded.total_tax`,
                    totalDiscount: sql`excluded.total_discount`,
                    tip: sql`excluded.tip`,
                    surcharge: sql`excluded.surcharge`,
                    pointsEarned: sql`excluded.points_earned`,
                    pointsDeducted: sql`excluded.points_deducted`,
                    pointsBalance: sql`excluded.points_balance`,
                    receiptDate: sql`excluded.receipt_date`,
                    cancelledAt: sql`excluded.cancelled_at`,
                    payments: sql`excluded.payments`,
                    totalDiscounts: sql`excluded.total_discounts`,
                    totalTaxes: sql`excluded.total_taxes`,
                    raw: sql`excluded.raw`,
                    connectionId: sql`excluded.connection_id`,
                    updatedAt: sql`excluded.updated_at`,
                  },
                });
              stats.receipts += batch.length;
            }

            const receiptIds = mapped.map((m) => m.id);
            if (receiptIds.length) {
              await db
                .delete(mirroredReceiptLines)
                .where(
                  and(
                    eq(mirroredReceiptLines.tenantId, params.tenantId),
                    inArray(mirroredReceiptLines.receiptId, receiptIds),
                  ),
                );
              const lineValues: Array<{
                id: string;
                tenantId: string;
                receiptId: string;
                externalItemId: string | null;
                externalVariantId: string | null;
                sku: string | null;
                name: string | null;
                quantity: string | null;
                price: string | null;
                raw: Record<string, unknown>;
              }> = [];
              for (const m of mapped) {
                for (const [idx, line] of m._lineItems.entries()) {
                  lineValues.push({
                    id: stableId(
                      "rline",
                      params.tenantId,
                      m.externalId,
                      String(idx),
                    ),
                    tenantId: params.tenantId,
                    receiptId: m.id,
                    externalItemId: asString(line.item_id),
                    externalVariantId: asString(line.variant_id),
                    sku: asString(line.sku),
                    name:
                      asString(line.item_name) ?? asString(line.name) ?? null,
                    quantity: asNumberString(line.quantity),
                    price:
                      asNumberString(line.price) ??
                      asNumberString(
                        (line.total_money as { amount?: unknown } | undefined)
                          ?.amount,
                      ) ??
                      asNumberString(line.total_money),
                    raw: line,
                  });
                }
              }
              for (const batch of chunk(lineValues, 200)) {
                if (!batch.length) continue;
                await db.insert(mirroredReceiptLines).values(batch);
                stats.receiptLines += batch.length;
              }
            }

            await emit({
              resource: "receipts",
              phase: "page",
              page: meta.page,
              upserted: stats.receipts,
              lines: stats.receiptLines,
              message: `Recibos · página ${meta.page} · ${stats.receipts} upserts · ${stats.receiptLines} líneas`,
            });
          },
        },
      );
      stats.receiptPages = pageResult.pages;
      await emit({
        resource: "receipts",
        phase: "done",
        upserted: stats.receipts,
        lines: stats.receiptLines,
        message: `Recibos listos: ${stats.receipts} en ${stats.receiptPages} páginas (${stats.receiptLines} líneas)`,
      });
    }

    const message = `Histórico OK desde ${since}: turnos ${stats.shifts}, recibos ${stats.receipts}, líneas ${stats.receiptLines}`;
    await db
      .update(syncRuns)
      .set({
        status: "ok",
        finishedAt: new Date(),
        stats,
        error: null,
      })
      .where(eq(syncRuns.id, runId));

    await emit({ resource: "all", phase: "done", message });
    return { ok: true, message, since, stats };
  } catch (err) {
    const message = err instanceof Error ? err.message : "error histórico";
    await db
      .update(syncRuns)
      .set({
        status: "error",
        finishedAt: new Date(),
        stats,
        error: message,
      })
      .where(eq(syncRuns.id, runId));
    await emit({ resource: "all", phase: "error", message });
    return { ok: false, message, since, stats };
  }
}
