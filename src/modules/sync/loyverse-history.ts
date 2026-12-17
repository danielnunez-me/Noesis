import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  mirroredReceiptLines,
  mirroredReceipts,
  mirroredShifts,
  posConnections,
  syncCursors,
  syncRuns,
} from "@/lib/db/schema";
import { decryptToken } from "@/lib/crypto/tokens";
import {
  LOYVERSE_PATHS,
  loyverseConnector,
} from "@/modules/integrations/loyverse";
import { isLoyversePatConfigured, env } from "@/lib/env";

/** Default historical window start (UTC) for first-time merchant backfills. */
export const LOYVERSE_HISTORY_DEFAULT_SINCE = "2026-01-01T00:00:00.000Z";

/** Overlap when resuming so edge-of-window updates are not missed. */
const RESUME_OVERLAP_MS = 5 * 60 * 1000;

export type HistoryResource = "shifts" | "receipts";

export type HistoryProgress = {
  resource: HistoryResource | "all";
  phase: "start" | "page" | "done" | "error";
  page?: number;
  upserted?: number;
  skipped?: number;
  lines?: number;
  message: string;
};

export type HistoryPullResult = {
  ok: boolean;
  message: string;
  since: string;
  resumed: boolean;
  stats: {
    shifts: number;
    shiftsSkipped: number;
    shiftPages: number;
    receipts: number;
    receiptsSkipped: number;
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

function remoteUpdatedAt(row: Record<string, unknown>): string | null {
  return asString(row.updated_at) ?? asString(row.created_at);
}

function existingRawUpdatedAt(raw: unknown): string | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  return asString(r.updated_at) ?? asString(r.created_at);
}

async function upsertHistoryCursor(params: {
  tenantId: string;
  connectionId: string;
  resource: HistoryResource;
  watermarkAt: Date | null;
  cursor?: string | null;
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
      status: "idle",
      updatedAt: now,
    });
    return;
  }
  const nextWatermark =
    params.watermarkAt &&
    (!existing.watermarkAt || params.watermarkAt > existing.watermarkAt)
      ? params.watermarkAt
      : existing.watermarkAt;
  await db
    .update(syncCursors)
    .set({
      cursor: params.cursor ?? existing.cursor,
      watermarkAt: nextWatermark,
      status: "idle",
      updatedAt: now,
    })
    .where(eq(syncCursors.id, existing.id));
}

/**
 * Resolve pull start for shifts/receipts.
 * Default: resume from sync_cursors watermark (or max mirror date) so
 * re-runs only fetch new/changed rows. Pass forceFull or an explicit since
 * with resume=false for a full historical window.
 */
export async function resolveHistorySince(params: {
  tenantId: string;
  connectionId: string;
  resource: HistoryResource;
  since?: string;
  resume?: boolean;
  forceFull?: boolean;
}): Promise<{ since: string; resumed: boolean }> {
  if (params.forceFull) {
    return {
      since: params.since ?? LOYVERSE_HISTORY_DEFAULT_SINCE,
      resumed: false,
    };
  }
  const resume = params.resume !== false;
  if (!resume && params.since) {
    return { since: params.since, resumed: false };
  }

  const db = getDb();
  const cursor = await db.query.syncCursors.findFirst({
    where: and(
      eq(syncCursors.connectionId, params.connectionId),
      eq(syncCursors.resource, params.resource),
    ),
  });
  let mirrorMax: Date | null = null;
  if (params.resource === "shifts") {
    const [row] = await db
      .select({ openedAt: mirroredShifts.openedAt })
      .from(mirroredShifts)
      .where(eq(mirroredShifts.tenantId, params.tenantId))
      .orderBy(desc(mirroredShifts.openedAt))
      .limit(1);
    mirrorMax = row?.openedAt ?? null;
  } else {
    const [row] = await db
      .select({ receiptDate: mirroredReceipts.receiptDate })
      .from(mirroredReceipts)
      .where(eq(mirroredReceipts.tenantId, params.tenantId))
      .orderBy(desc(mirroredReceipts.receiptDate))
      .limit(1);
    mirrorMax = row?.receiptDate ?? null;
  }
  // Prefer the later of cursor watermark and mirror max so a stale cursor
  // never re-pulls history already in Postgres.
  let watermark = cursor?.watermarkAt ?? null;
  if (mirrorMax && (!watermark || mirrorMax > watermark)) {
    watermark = mirrorMax;
  }

  if (watermark) {
    const sinceDate = new Date(watermark.getTime() - RESUME_OVERLAP_MS);
    return { since: sinceDate.toISOString(), resumed: true };
  }

  return {
    since: params.since ?? LOYVERSE_HISTORY_DEFAULT_SINCE,
    resumed: false,
  };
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
 * Shifts + Receipts sync (official GET only).
 * By default resumes from sync_cursors / mirror max so re-runs stay fluid
 * and skip unchanged rows. Use forceFull for a full window from 2026-01-01.
 */
export async function pullLoyverseHistory(params: {
  tenantId: string;
  connectionId: string;
  /** ISO start override; ignored when resume finds a watermark (unless forceFull). */
  since?: string;
  /** Resume from watermark (default true). */
  resume?: boolean;
  /** Ignore watermarks and pull from since / default window. */
  forceFull?: boolean;
  resources?: HistoryResource[];
  maxPages?: number;
  onProgress?: (p: HistoryProgress) => void | Promise<void>;
}): Promise<HistoryPullResult> {
  const resources = params.resources?.length
    ? params.resources
    : (["shifts", "receipts"] as HistoryResource[]);
  const maxPages = params.maxPages ?? 500;
  const emit = async (p: HistoryProgress) => {
    await params.onProgress?.(p);
  };

  const sinceResolved = await Promise.all(
    resources.map((resource) =>
      resolveHistorySince({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource,
        since: params.since,
        resume: params.resume,
        forceFull: params.forceFull,
      }),
    ),
  );
  const sinceByResource = Object.fromEntries(
    resources.map((r, i) => [r, sinceResolved[i]]),
  ) as Record<HistoryResource, { since: string; resumed: boolean }>;
  const anyResumed = sinceResolved.some((s) => s.resumed);
  const sinceLabel = resources
    .map((r) => `${r}@${sinceByResource[r].since}`)
    .join(", ");

  const db = getDb();
  const runId = randomUUID();
  await db.insert(syncRuns).values({
    id: runId,
    tenantId: params.tenantId,
    connectionId: params.connectionId,
    kind: anyResumed ? "incremental" : "historical",
    status: "running",
    startedAt: new Date(),
  });

  const stats = {
    shifts: 0,
    shiftsSkipped: 0,
    shiftPages: 0,
    receipts: 0,
    receiptsSkipped: 0,
    receiptPages: 0,
    receiptLines: 0,
  };

  try {
    const accessToken = await resolveAccessToken(params.connectionId);
    await emit({
      resource: "all",
      phase: "start",
      message: anyResumed
        ? `Sync incremental (solo nuevos/cambios) · ${sinceLabel}`
        : `Sincronización histórica · ${sinceLabel}`,
    });

    if (resources.includes("shifts")) {
      const { since } = sinceByResource.shifts;
      let maxWatermark: Date | null = null;
      await emit({
        resource: "shifts",
        phase: "start",
        message: `Descargando turnos desde ${since}…`,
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

            const existingRows = mapped.length
              ? await db
                  .select({
                    externalId: mirroredShifts.externalId,
                    raw: mirroredShifts.raw,
                  })
                  .from(mirroredShifts)
                  .where(
                    and(
                      eq(mirroredShifts.tenantId, params.tenantId),
                      inArray(
                        mirroredShifts.externalId,
                        mapped.map((m) => m.externalId),
                      ),
                    ),
                  )
              : [];
            const existingByExt = new Map(
              existingRows.map((e) => [e.externalId, e]),
            );

            const toWrite: typeof mapped = [];
            for (const row of mapped) {
              const remoteAt = remoteUpdatedAt(row.raw);
              const opened = row.openedAt;
              if (opened && (!maxWatermark || opened > maxWatermark)) {
                maxWatermark = opened;
              }
              const remoteMs = remoteAt ? asDate(remoteAt) : null;
              if (remoteMs && (!maxWatermark || remoteMs > maxWatermark)) {
                maxWatermark = remoteMs;
              }
              const existing = existingByExt.get(row.externalId);
              if (
                existing &&
                remoteAt &&
                existingRawUpdatedAt(existing.raw) === remoteAt
              ) {
                stats.shiftsSkipped += 1;
                continue;
              }
              toWrite.push(row);
            }

            for (const batch of chunk(toWrite, 100)) {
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
              skipped: stats.shiftsSkipped,
              message: `Turnos · pág ${meta.page} · ${stats.shifts} upserts · ${stats.shiftsSkipped} sin cambios`,
            });
          },
        },
      );
      stats.shiftPages = pageResult.pages;
      await upsertHistoryCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "shifts",
        watermarkAt: maxWatermark ?? new Date(),
        cursor: pageResult.nextCursor ?? null,
      });
      await emit({
        resource: "shifts",
        phase: "done",
        upserted: stats.shifts,
        skipped: stats.shiftsSkipped,
        message: `Turnos: ${stats.shifts} upserts · ${stats.shiftsSkipped} omitidos · ${stats.shiftPages} págs`,
      });
    }

    if (resources.includes("receipts")) {
      const { since } = sinceByResource.receipts;
      let maxWatermark: Date | null = null;
      await emit({
        resource: "receipts",
        phase: "start",
        message: `Descargando recibos desde ${since}…`,
      });
      const pageResult = await loyverseConnector.forEachPage(
        accessToken,
        LOYVERSE_PATHS.receipts,
        "receipts",
        // Prefer updated_at_min when resuming so edits to older receipts are caught.
        sinceByResource.receipts.resumed
          ? { updated_at_min: since }
          : { created_at_min: since },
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

            const existingRows = mapped.length
              ? await db
                  .select({
                    externalId: mirroredReceipts.externalId,
                    raw: mirroredReceipts.raw,
                  })
                  .from(mirroredReceipts)
                  .where(
                    and(
                      eq(mirroredReceipts.tenantId, params.tenantId),
                      inArray(
                        mirroredReceipts.externalId,
                        mapped.map((m) => m.externalId),
                      ),
                    ),
                  )
              : [];
            const existingByExt = new Map(
              existingRows.map((e) => [e.externalId, e]),
            );

            const toWrite: typeof mapped = [];
            for (const row of mapped) {
              const remoteAt = remoteUpdatedAt(row.raw);
              const stamped =
                (remoteAt ? asDate(remoteAt) : null) ?? row.receiptDate ?? null;
              if (stamped && (!maxWatermark || stamped > maxWatermark)) {
                maxWatermark = stamped;
              }
              const existing = existingByExt.get(row.externalId);
              if (
                existing &&
                remoteAt &&
                existingRawUpdatedAt(existing.raw) === remoteAt
              ) {
                stats.receiptsSkipped += 1;
                continue;
              }
              toWrite.push(row);
            }

            const receiptValues = toWrite.map(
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

            const receiptIds = toWrite.map((m) => m.id);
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
              for (const m of toWrite) {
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
              skipped: stats.receiptsSkipped,
              lines: stats.receiptLines,
              message: `Recibos · pág ${meta.page} · ${stats.receipts} upserts · ${stats.receiptsSkipped} sin cambios · ${stats.receiptLines} líneas`,
            });
          },
        },
      );
      stats.receiptPages = pageResult.pages;
      await upsertHistoryCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "receipts",
        watermarkAt: maxWatermark ?? new Date(),
        cursor: pageResult.nextCursor ?? null,
      });
      await emit({
        resource: "receipts",
        phase: "done",
        upserted: stats.receipts,
        skipped: stats.receiptsSkipped,
        lines: stats.receiptLines,
        message: `Recibos: ${stats.receipts} upserts · ${stats.receiptsSkipped} omitidos · ${stats.receiptPages} págs`,
      });
    }

    const since =
      sinceByResource.receipts?.since ??
      sinceByResource.shifts?.since ??
      LOYVERSE_HISTORY_DEFAULT_SINCE;
    const message = anyResumed
      ? `Incremental OK: turnos ${stats.shifts} (+${stats.shiftsSkipped} omitidos), recibos ${stats.receipts} (+${stats.receiptsSkipped} omitidos), líneas ${stats.receiptLines}`
      : `Histórico OK desde ${since}: turnos ${stats.shifts}, recibos ${stats.receipts}, líneas ${stats.receiptLines}`;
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
    return { ok: true, message, since, resumed: anyResumed, stats };
  } catch (err) {
    const since =
      sinceByResource.receipts?.since ??
      sinceByResource.shifts?.since ??
      LOYVERSE_HISTORY_DEFAULT_SINCE;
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
    return { ok: false, message, since, resumed: anyResumed, stats };
  }
}
