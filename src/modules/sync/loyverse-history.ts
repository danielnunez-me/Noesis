/**
 * Shifts + receipts → Postgres (official GET only).
 * This is the only writer of mirrored_shifts, mirrored_receipts and
 * mirrored_receipt_lines. It inserts and updates; it never deletes rows.
 */
import { and, eq, getTableColumns, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  mirroredReceiptLines,
  mirroredReceipts,
  mirroredShifts,
  posConnections,
} from "@/lib/db/schema";
import { decryptToken } from "@/lib/crypto/tokens";
import {
  LOYVERSE_PATHS,
  loyverseConnector,
} from "@/modules/integrations/loyverse";
import { isLoyversePatConfigured, env } from "@/lib/env";
import {
  DAY,
  decideHistoryWrite,
  decodeCoverage,
  encodeCoverage,
  nextWatermark,
  planWindow,
  sameJson,
  type WindowPlan,
} from "./sync-policy";
import { readCursor, stableId, startSyncTracker, syncErrorMessage, writeCursor } from "./sync-run";
import {
  SYNC_HISTORY_START,
  describeCounts,
  emptyCounts,
  type SyncCounts,
  type SyncProgress,
  type SyncSummary,
} from "./sync-summary";

/** Default historical window start (UTC). */
export const LOYVERSE_HISTORY_DEFAULT_SINCE = SYNC_HISTORY_START;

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

export type HistoryStats = {
  shifts: number;
  shiftsSkipped: number;
  shiftPages: number;
  receipts: number;
  receiptsSkipped: number;
  receiptPages: number;
  receiptLines: number;
};

export type HistoryPullResult = {
  ok: boolean;
  message: string;
  since: string;
  resumed: boolean;
  stats: HistoryStats;
  summary: SyncSummary;
  notes: string[];
};

export type HistorySource = typeof loyverseConnector.forEachPage;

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
    _lineItems: asJsonArray(receipt.line_items),
  };
}

function mapLine(tenantId: string, receiptId: string, ext: string, line: Record<string, unknown>, idx: number) {
  return {
    id: stableId("rline", tenantId, ext, String(idx)),
    tenantId,
    receiptId,
    externalItemId: asString(line.item_id),
    externalVariantId: asString(line.variant_id),
    sku: asString(line.sku),
    name: asString(line.item_name) ?? asString(line.name) ?? null,
    quantity: asNumberString(line.quantity),
    price:
      asNumberString(line.price) ??
      asNumberString((line.total_money as { amount?: unknown } | undefined)?.amount) ??
      asNumberString(line.total_money),
    raw: line,
  };
}

function uniqueById<T extends { externalId: string }>(rows: (T | null)[]): T[] {
  const map = new Map<string, T>();
  for (const r of rows) if (r) map.set(r.externalId, r);
  return [...map.values()];
}

const bump = (max: Date | null, d: Date | null) => (d && (!max || d > max) ? d : max);
const day = (d: Date) => d.toISOString().slice(0, 10).split("-").reverse().join("/");

/** Share of the window already read; Loyverse returns newest first. */
function windowFraction(from: Date, oldest: Date | null): number | null {
  if (!oldest) return null;
  const span = Date.now() - from.getTime();
  if (span < DAY) return null;
  return Math.min(1, Math.max(0, (Date.now() - oldest.getTime()) / span));
}

export async function resolveHistoryWindow(params: {
  tenantId: string;
  connectionId: string;
  resource: HistoryResource;
  since?: string;
  full?: boolean;
}): Promise<WindowPlan & { watermarkAt: Date | null }> {
  const db = getDb();
  const cursor = await readCursor(params.connectionId, params.resource);
  let hasRows: boolean;
  if (params.resource === "shifts") {
    const [any] = await db
      .select({ id: mirroredShifts.id })
      .from(mirroredShifts)
      .where(eq(mirroredShifts.tenantId, params.tenantId))
      .limit(1);
    hasRows = Boolean(any);
  } else {
    const [any] = await db
      .select({ id: mirroredReceipts.id })
      .from(mirroredReceipts)
      .where(eq(mirroredReceipts.tenantId, params.tenantId))
      .limit(1);
    hasRows = Boolean(any);
  }
  const watermarkAt = cursor?.watermarkAt ?? null;
  const plan = planWindow({
    since: params.since,
    full: params.full,
    watermarkAt,
    coveredFrom: decodeCoverage(cursor?.cursor),
    hasRows,
    // /shifts filters by opening date and only lists closed shifts, so a shift
    // left open for months surfaces behind any watermark. The list is small.
    rereadAll: params.resource === "shifts",
  });
  return { ...plan, watermarkAt: hasRows ? watermarkAt : null };
}

async function countHistory(tenantId: string): Promise<number[]> {
  const db = getDb();
  const n = sql<number>`count(*)::int`;
  const rows = await Promise.all([
    db.select({ n }).from(mirroredShifts).where(eq(mirroredShifts.tenantId, tenantId)),
    db.select({ n }).from(mirroredReceipts).where(eq(mirroredReceipts.tenantId, tenantId)),
    db.select({ n }).from(mirroredReceiptLines).where(eq(mirroredReceiptLines.tenantId, tenantId)),
  ]);
  return rows.map((r) => Number(r[0]?.n ?? 0));
}

type HistoryParams = {
  tenantId: string;
  connectionId: string;
  /** ISO start. When earlier than the covered range, the gap is filled. */
  since?: string;
  /** false is the same as forceFull. */
  resume?: boolean;
  /** Re-read the whole window from `since` or the default start. */
  forceFull?: boolean;
  resources?: HistoryResource[];
  maxPages?: number;
  onProgress?: (p: HistoryProgress) => void | Promise<void>;
  /** Injected page reader (tests). */
  source?: HistorySource;
};

type EngineResult = {
  since: string;
  resumed: boolean;
  stats: HistoryStats;
  summary: SyncSummary;
  notes: string[];
};

export function newHistoryResult(): EngineResult {
  return {
    since: LOYVERSE_HISTORY_DEFAULT_SINCE,
    resumed: false,
    stats: { shifts: 0, shiftsSkipped: 0, shiftPages: 0, receipts: 0, receiptsSkipped: 0, receiptPages: 0, receiptLines: 0 },
    summary: {},
    notes: [],
  };
}

function assertComplete(label: string, nextCursor: string | null, pages: number) {
  if (nextCursor) {
    throw new Error(
      `${label}: la descarga quedó incompleta tras ${pages} páginas. Lo descargado se conservó y la próxima sincronización retomará el rango pendiente.`,
    );
  }
}

/** Shared engine, also used by the catalog pull. Throws on failure. */
export async function syncHistoryInto(
  params: HistoryParams,
  out: EngineResult = newHistoryResult(),
  report?: (p: SyncProgress) => Promise<void>,
): Promise<EngineResult> {
  const { tenantId, connectionId } = params;
  const db = getDb();
  const resources = params.resources?.length
    ? [...new Set(params.resources)]
    : (["shifts", "receipts"] as HistoryResource[]);
  const full = Boolean(params.forceFull) || params.resume === false;
  const maxPages = params.maxPages ?? 2000;
  const source: HistorySource =
    params.source ?? ((...args) => loyverseConnector.forEachPage(...args));
  const accessToken = params.source ? "" : await resolveAccessToken(connectionId);
  const emit = async (p: HistoryProgress) => {
    await params.onProgress?.(p);
  };
  const { stats, summary } = out;

  const plans = new Map<HistoryResource, Awaited<ReturnType<typeof resolveHistoryWindow>>>();
  for (const resource of resources) {
    plans.set(resource, await resolveHistoryWindow({ tenantId, connectionId, resource, since: params.since, full }));
  }
  const all = [...plans.values()];
  out.resumed = all.every((p) => p.resumed);
  out.since = new Date(Math.min(...all.map((p) => p.from.getTime()))).toISOString();

  const before = await countHistory(tenantId);

  const finishResource = async (
    resource: HistoryResource,
    label: string,
    plan: WindowPlan & { watermarkAt: Date | null },
    seen: Date | null,
    result: { pages: number; nextCursor: string | null },
  ) => {
    assertComplete(label, result.nextCursor, result.pages);
    await writeCursor({
      tenantId,
      connectionId,
      resource,
      cursor: encodeCoverage(plan.coverageAfter),
      watermarkAt: nextWatermark(plan.watermarkAt, seen),
    });
    if (plan.fillingGap) {
      out.notes.push(`${label}: se completó el historial pendiente desde el ${day(plan.from)}.`);
    }
  };

  const start = async (resource: HistoryResource, label: string, plan: WindowPlan, step: number) => {
    summary[resource] = emptyCounts();
    const message = plan.resumed
      ? `${label}: buscando novedades…`
      : `${label}: descargando historial desde el ${day(plan.from)}…`;
    await emit({ resource, phase: "start", message });
    await report?.({ message, step, steps: resources.length });
    return summary[resource];
  };

  const tick = async (
    resource: HistoryResource,
    label: string,
    c: SyncCounts,
    page: number,
    step: number,
    fraction: number | null,
  ) => {
    const message = `${label}: página ${page} · ${describeCounts(c)}`;
    await emit({ resource, phase: "page", page, upserted: c.created + c.updated, skipped: c.skipped, message });
    await report?.({ message, step, steps: resources.length, fraction });
  };

  const done = async (resource: HistoryResource, label: string, c: SyncCounts) => {
    await emit({ resource, phase: "done", upserted: c.created + c.updated, skipped: c.skipped, message: `${label}: ${describeCounts(c)}` });
  };

  let step = 0;
  const shiftPlan = plans.get("shifts");
  if (shiftPlan) {
    const c = await start("shifts", "Turnos", shiftPlan, step);
    let seen: Date | null = null;
    const result = await source(
      accessToken,
      LOYVERSE_PATHS.shifts,
      "shifts",
      { created_at_min: shiftPlan.from.toISOString() },
      {
        maxPages,
        pageDelayMs: 250,
        strict: true,
        onPage: async (rows, meta) => {
          stats.shiftPages = meta.page;
          const mapped = uniqueById(rows.map((r) => mapShiftRow(tenantId, connectionId, r)));
          c.skipped += rows.filter((r) => !asString(r.id)).length;
          const existing = mapped.length
            ? await db
                .select({ externalId: mirroredShifts.externalId, raw: mirroredShifts.raw, openedAt: mirroredShifts.openedAt })
                .from(mirroredShifts)
                .where(and(eq(mirroredShifts.tenantId, tenantId), inArray(mirroredShifts.externalId, mapped.map((m) => m.externalId))))
            : [];
          const byExt = new Map(existing.map((e) => [e.externalId, e]));
          const toWrite: typeof mapped = [];
          let created = 0;
          for (const row of mapped) {
            seen = bump(seen, row.openedAt);
            const prev = byExt.get(row.externalId);
            const d = decideHistoryWrite("shift", prev?.raw, row.raw, Boolean(prev));
            if (d.action === "skip" && !(prev && !prev.openedAt && row.openedAt)) {
              c.skipped += 1;
              continue;
            }
            if (d.action === "create") created += 1;
            toWrite.push(d.action === "update" ? mapShiftRow(tenantId, connectionId, d.raw)! : row);
          }
          for (const batch of chunk(toWrite, 100)) {
            await db
              .insert(mirroredShifts)
              .values(batch)
              .onConflictDoUpdate({
                target: [mirroredShifts.tenantId, mirroredShifts.externalId],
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
          }
          c.created += created;
          c.updated += toWrite.length - created;
          stats.shifts = c.created + c.updated;
          stats.shiftsSkipped = c.skipped;
          await tick("shifts", "Turnos", c, meta.page, step, windowFraction(shiftPlan.from, mapped.at(-1)?.openedAt ?? null));
        },
      },
    );
    stats.shiftPages = result.pages;
    await finishResource("shifts", "Turnos", shiftPlan, seen, result);
    await done("shifts", "Turnos", c);
    step += 1;
  }

  const receiptPlan = plans.get("receipts");
  if (receiptPlan) {
    const c = await start("receipts", "Recibos", receiptPlan, step);
    const lc = (summary.receiptLines = emptyCounts());
    let seen: Date | null = null;
    const from = receiptPlan.from.toISOString();
    const result = await source(
      accessToken,
      LOYVERSE_PATHS.receipts,
      "receipts",
      // updated_at_min also catches edits and cancellations of older receipts.
      receiptPlan.resumed ? { updated_at_min: from } : { created_at_min: from },
      {
        maxPages,
        pageDelayMs: 300,
        strict: true,
        onPage: async (rows, meta) => {
          stats.receiptPages = meta.page;
          const all = rows.map((r) => mapReceiptRow(tenantId, connectionId, r));
          const mapped = uniqueById(all);
          c.skipped += all.filter((r) => !r).length;
          const existing = mapped.length
            ? await db
                .select({ id: mirroredReceipts.id, externalId: mirroredReceipts.externalId, raw: mirroredReceipts.raw, receiptDate: mirroredReceipts.receiptDate })
                .from(mirroredReceipts)
                .where(and(eq(mirroredReceipts.tenantId, tenantId), inArray(mirroredReceipts.externalId, mapped.map((m) => m.externalId))))
            : [];
          const byExt = new Map(existing.map((e) => [e.externalId, e]));
          const storedLines = existing.length
            ? await db
                .select({ id: mirroredReceiptLines.id, receiptId: mirroredReceiptLines.receiptId, raw: mirroredReceiptLines.raw })
                .from(mirroredReceiptLines)
                .where(and(eq(mirroredReceiptLines.tenantId, tenantId), inArray(mirroredReceiptLines.receiptId, existing.map((e) => e.id))))
            : [];
          const linesById = new Map(storedLines.map((l) => [l.id, l.raw]));
          const lineCount = new Map<string, number>();
          for (const l of storedLines) lineCount.set(l.receiptId, (lineCount.get(l.receiptId) ?? 0) + 1);

          const toWrite: Omit<(typeof mapped)[number], "_lineItems">[] = [];
          const linesToWrite: ReturnType<typeof mapLine>[] = [];
          let created = 0;
          let linesCreated = 0;
          let linesSkipped = 0;
          for (const incoming of mapped) {
            seen = bump(seen, asDate(incoming.raw.updated_at) ?? asDate(incoming.raw.created_at) ?? incoming.receiptDate);
            const prev = byExt.get(incoming.externalId);
            const d = decideHistoryWrite("receipt", prev?.raw, incoming.raw, Boolean(prev));
            const repair = d.action === "skip" && d.reason === "unchanged" && prev && !prev.receiptDate && incoming.receiptDate;
            const row = d.action === "update" ? mapReceiptRow(tenantId, connectionId, d.raw)! : incoming;
            const { _lineItems: items, ...values } = row;
            const receiptId = prev?.id ?? values.id;
            if (d.action === "skip" && !repair) c.skipped += 1;
            else {
              if (d.action === "create") created += 1;
              toWrite.push(values);
            }
            if (d.action === "skip" && d.reason === "stale") {
              linesSkipped += lineCount.get(receiptId) ?? 0;
              continue;
            }
            items.forEach((line, idx) => {
              const l = mapLine(tenantId, receiptId, values.externalId, line, idx);
              if (!linesById.has(l.id)) {
                linesCreated += 1;
                linesToWrite.push(l);
              } else if (sameJson(linesById.get(l.id), line)) linesSkipped += 1;
              else linesToWrite.push(l);
            });
          }

          if (toWrite.length || linesToWrite.length) {
            await db.transaction(async (tx) => {
              for (const batch of chunk(toWrite, 100)) {
                await tx
                  .insert(mirroredReceipts)
                  .values(batch)
                  .onConflictDoUpdate({
                    target: [mirroredReceipts.tenantId, mirroredReceipts.externalId],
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
              }
              const cols = getTableColumns(mirroredReceiptLines);
              const ex = (k: keyof typeof cols) => sql.raw(`excluded."${cols[k].name}"`);
              for (const batch of chunk(linesToWrite, 300)) {
                await tx
                  .insert(mirroredReceiptLines)
                  .values(batch)
                  .onConflictDoUpdate({
                    target: mirroredReceiptLines.id,
                    set: {
                      externalItemId: ex("externalItemId"),
                      externalVariantId: ex("externalVariantId"),
                      sku: ex("sku"),
                      name: ex("name"),
                      quantity: ex("quantity"),
                      price: ex("price"),
                      raw: ex("raw"),
                    },
                  });
              }
            });
          }
          c.created += created;
          c.updated += toWrite.length - created;
          lc.created += linesCreated;
          lc.updated += linesToWrite.length - linesCreated;
          lc.skipped += linesSkipped;
          stats.receipts = c.created + c.updated;
          stats.receiptsSkipped = c.skipped;
          stats.receiptLines = lc.created + lc.updated;
          await tick("receipts", "Recibos", c, meta.page, step, windowFraction(receiptPlan.from, mapped.at(-1)?.receiptDate ?? null));
        },
      },
    );
    stats.receiptPages = result.pages;
    await finishResource("receipts", "Recibos", receiptPlan, seen, result);
    await done("receipts", "Recibos", c);
  }

  const after = await countHistory(tenantId);
  if (after.some((n, i) => n < before[i])) {
    throw new Error("La verificación de integridad detectó menos registros de historial que antes de sincronizar.");
  }
  return out;
}

/**
 * Shifts + Receipts sync (official GET only).
 * Incremental by default, but only once the full window is known to be stored.
 */
export async function pullLoyverseHistory(
  params: HistoryParams & { runId?: string },
): Promise<HistoryPullResult> {
  const full = Boolean(params.forceFull) || params.resume === false;
  const tracker = await startSyncTracker({
    tenantId: params.tenantId,
    connectionId: params.connectionId,
    block: "history",
    mode: full ? "full" : "incremental",
    runId: params.runId,
  });
  const out = newHistoryResult();
  try {
    await syncHistoryInto(params, out, (p) => tracker.progress(p, out.summary));
    const parts = [
      out.summary.shifts && `Turnos: ${describeCounts(out.summary.shifts)}`,
      out.summary.receipts && `Recibos: ${describeCounts(out.summary.receipts)}`,
    ].filter(Boolean);
    const message = parts.join(" | ");
    await tracker.finish({ ok: true, stats: out.stats, summary: out.summary, notes: out.notes });
    await params.onProgress?.({ resource: "all", phase: "done", message });
    return { ok: true, message, ...out };
  } catch (err) {
    const message = syncErrorMessage(err, "Error al sincronizar turnos y recibos");
    await tracker.finish({ ok: false, stats: out.stats, summary: out.summary, notes: out.notes, error: message });
    await params.onProgress?.({ resource: "all", phase: "error", message });
    return { ok: false, message, ...out };
  }
}
