/**
 * Pull Loyverse Back Office resources → Postgres mirrors (upsert, no dupes).
 *
 * Default: incremental — resume from sync_cursors / mirror max dates, skip
 * unchanged list rows (no detail re-fetch). Pass forceFull for a full re-sync.
 */
import { createHash, randomUUID } from "node:crypto";
import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  mirroredBoInventoryCounts,
  mirroredBoPurchaseOrders,
  mirroredBoStockAdjustments,
  mirroredBoTimecards,
  syncCursors,
  syncRuns,
} from "@/lib/db/schema";
import { isLoyverseBackofficeConfigured } from "@/lib/env";
import {
  getPurchaseOrderDetail,
  getStockAdjustmentDetail,
  getInventoryCountDetail,
  getTimecardById,
  listInventoryCounts,
  listPurchaseOrders,
  listStockAdjustments,
  listTimecards,
  listTimeclockReport,
  ensureBoSession,
  type BoJson,
  asArray,
  asNumber,
  asRecord,
  asString,
  pickExternalId,
  boMoneyStr,
  boQtyStr,
  preferBoRaw,
  sumBoRaw,
  normalizePoLine,
  normalizeLandedCost,
  normalizeAdjLine,
  normalizeCountLine,
  sumNormalizedLineAmounts,
  moneyLooksLikeCentsScale,
} from "@/modules/integrations/loyverse/backoffice";

/** First-time / forceFull window start (aligns with history default). */
export const LOYVERSE_BO_DEFAULT_SINCE = "2026-01-01T00:00:00.000Z";

/** Overlap when resuming so edge-of-window updates are not missed. */
const RESUME_OVERLAP_MS = 5 * 60 * 1000;

export type BoSyncResource =
  | "purchase_orders"
  | "stock_adjustments"
  | "inventory_counts"
  | "timecards"
  | "timeclock";

export type BoSyncProgress = {
  resource: BoSyncResource | "all";
  phase: "start" | "page" | "done" | "error";
  upserted?: number;
  skipped?: number;
  message: string;
};

function stableId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

function asDate(v: unknown): Date | null {
  if (typeof v === "number" && Number.isFinite(v)) {
    // Loyverse often uses epoch millis or seconds.
    const ms = v > 1e12 ? v : v > 1e9 ? v : v * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof v === "string" && v.trim()) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function numStr(v: unknown): string | null {
  const n = asNumber(v);
  return n == null ? null : String(n);
}

function storeFields(row: BoJson) {
  const outlet = asRecord(row.outlet) ?? asRecord(row.store);
  return {
    storeExternalId:
      pickExternalId(row, "outletId", "storeId", "merchantId") ??
      (outlet ? pickExternalId(outlet, "id", "uuid") : null),
    storeName:
      asString(row.outletName) ??
      asString(row.storeName) ??
      // List payloads often put the store name in a bare string field.
      asString(row.store) ??
      asString(row.outlet) ??
      (outlet ? asString(outlet.name) : null),
  };
}

function lineArray(row: BoJson): Record<string, unknown>[] {
  const candidates = [
    row.items,
    row.lines,
    row.wares,
    row.orderItems,
    row.adjustmentItems,
  ];
  for (const c of candidates) {
    const arr = asArray(c)
      .map((x) => asRecord(x))
      .filter((x): x is BoJson => Boolean(x));
    if (arr.length) return arr;
  }
  return [];
}

/** Detail endpoints that return a bare line array. */
function linesFromDetailJson(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) {
    return json
      .map((x) => asRecord(x))
      .filter((x): x is BoJson => Boolean(x));
  }
  const root = asRecord(json);
  if (!root) return [];
  return lineArray(root);
}

/**
 * getInventoryCountOrderById → flat header + items
 * (outletName, merchantName, comment, orderNo, status, …).
 */
function mergeInventoryCountDetail(listRow: BoJson, json: unknown): BoJson {
  const body = asRecord(json);
  if (!body) return listRow;
  const items = asArray(body.items)
    .map((x) => asRecord(x))
    .filter((x): x is BoJson => Boolean(x));
  const lines = items.length ? items : linesFromDetailJson(json);
  return {
    ...listRow,
    ...body,
    merchantName:
      asString(body.merchantName) ?? asString(listRow.merchantName),
    comment:
      asString(body.comment) ??
      asString(body.notes) ??
      asString(listRow.comment),
    orderNo:
      asString(body.orderNo) ??
      asString(body.code) ??
      asString(listRow.code) ??
      asString(listRow.orderNo),
    outletName:
      asString(body.outletName) ?? asString(listRow.outletName),
    status: asString(body.status) ?? asString(listRow.status),
    items: lines.length ? lines : listRow.items,
    lines: lines.length ? lines : listRow.lines,
  };
}

/**
 * getStockAdjustmentDetail → { result, adjustData, items }
 * Header fields (merchantName, comment, reason, store…) live under adjustData.
 */
function mergeStockAdjustmentDetail(listRow: BoJson, json: unknown): BoJson {
  const body = asRecord(json);
  if (!body) return listRow;
  const adjustData = asRecord(body.adjustData) ?? asRecord(body.orderData) ?? {};
  const items = asArray(body.items)
    .map((x) => asRecord(x))
    .filter((x): x is BoJson => Boolean(x));
  const lines = items.length ? items : linesFromDetailJson(json);
  return {
    ...listRow,
    ...adjustData,
    // Prefer detail header fields for employee/note.
    merchantName:
      asString(adjustData.merchantName) ?? asString(listRow.merchantName),
    comment:
      asString(adjustData.comment) ??
      asString(adjustData.notes) ??
      asString(listRow.comment),
    items: lines.length ? lines : listRow.items,
    lines: lines.length ? lines : listRow.lines,
  };
}

/**
 * getPurchaseOrderDetail → { result, supplier, orderData, items, landedCosts }
 * orderData often zeros amount / amountLandedCost while list + landedCosts hold
 * the real cent integers — prefer non-zero list/sum over zeroed orderData.
 */
function mergePurchaseOrderDetail(listRow: BoJson, json: unknown): BoJson {
  const body = asRecord(json);
  if (!body) return listRow;
  const orderData = asRecord(body.orderData) ?? {};
  const supplier = asRecord(body.supplier);
  const items = asArray(body.items)
    .map((x) => asRecord(x))
    .filter((x): x is BoJson => Boolean(x));
  const landedCosts = asArray(body.landedCosts)
    .map((x) => asRecord(x))
    .filter((x): x is BoJson => Boolean(x));
  const itemsSum = sumBoRaw(items, "amount");
  const landedSum = sumBoRaw(landedCosts, "amount");
  const amount = preferBoRaw(
    orderData.amount,
    listRow.amount,
    itemsSum || null,
    landedSum || null,
  );
  const amountLandedCost = preferBoRaw(
    orderData.amountLandedCost,
    listRow.amountLandedCost,
    landedSum || null,
  );
  const amountItems = preferBoRaw(
    orderData.amountItems,
    listRow.amountItems,
    itemsSum || null,
  );
  const receivedTotal = preferBoRaw(
    orderData.receivedTotal,
    listRow.receivedTotal,
  );
  const receivedCurrent = preferBoRaw(
    orderData.receivedCurrent,
    listRow.receivedCurrent,
  );
  return {
    ...listRow,
    ...orderData,
    amount,
    amountLandedCost,
    amountItems,
    receivedTotal,
    receivedCurrent,
    supplier: supplier ?? listRow.supplier,
    items: items.length ? items : listRow.items,
    landedCosts,
  };
}

/** ownercab totalHours is milliseconds (not hours). */
function hoursFromBoDuration(row: BoJson): string | null {
  const raw =
    asNumber(row.totalHours) ?? asNumber(row.hours) ?? asNumber(row.duration);
  if (raw == null) return null;
  // Values >> 24 are almost certainly ms (e.g. 5583849 ≈ 1.55h).
  if (Math.abs(raw) > 48) return String(raw / 3_600_000);
  return String(raw);
}

function asBool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  return null;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/** Stable list fingerprint — detail-only fields must not affect the sig. */
function listSignature(
  resource: BoSyncResource,
  row: BoJson,
): string {
  const pick = (keys: string[]) => {
    const o: Record<string, unknown> = {};
    for (const k of keys) o[k] = row[k] ?? null;
    return JSON.stringify(o);
  };
  switch (resource) {
    case "purchase_orders":
      // Scalars only — detail merge replaces supplier with an object.
      return pick([
        "id",
        "order",
        "status",
        "poDate",
        "expectedDate",
        "storeId",
        "receivedTotal",
        "receivedCurrent",
        "amountItems",
        "amountLandedCost",
        "amount",
        "expired",
        "comment",
      ]);
    case "stock_adjustments":
      return pick([
        "id",
        "number",
        "date",
        "reason",
        "quantityAdjusted",
        "status",
        "comment",
      ]);
    case "inventory_counts":
      return pick([
        "id",
        "code",
        "created",
        "reconciled",
        "outletName",
        "status",
        "comment",
        "merchantName",
      ]);
    case "timecards":
    case "timeclock":
      return pick([
        "id",
        "merchantName",
        "merchantId",
        "outletName",
        "outletId",
        "employeeName",
        "employeeId",
        "name",
        "clockIn",
        "clockOut",
        "startDate",
        "endDate",
        "from",
        "to",
        "isOpened",
        "isOutsideOfRange",
        "totalHours",
        "hours",
        "eventType",
      ]);
  }
}

async function upsertBoCursor(params: {
  tenantId: string;
  connectionId: string;
  resource: BoSyncResource;
  watermarkAt: Date | null;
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
      watermarkAt: nextWatermark,
      status: "idle",
      updatedAt: now,
    })
    .where(eq(syncCursors.id, existing.id));
}

/**
 * Resolve resume watermark for a BO resource.
 * Prefer later of sync_cursors.watermark_at and max mirror date.
 */
export async function resolveBoWatermark(params: {
  tenantId: string;
  connectionId: string;
  resource: BoSyncResource;
  resume?: boolean;
  forceFull?: boolean;
}): Promise<{ watermarkAt: Date | null; resumed: boolean; sinceMs: number | null }> {
  if (params.forceFull || params.resume === false) {
    return {
      watermarkAt: null,
      resumed: false,
      sinceMs: Date.parse(LOYVERSE_BO_DEFAULT_SINCE),
    };
  }

  const db = getDb();
  const cursor = await db.query.syncCursors.findFirst({
    where: and(
      eq(syncCursors.connectionId, params.connectionId),
      eq(syncCursors.resource, params.resource),
    ),
  });

  let mirrorMax: Date | null = null;
  if (params.resource === "purchase_orders") {
    const [row] = await db
      .select({ documentDate: mirroredBoPurchaseOrders.documentDate })
      .from(mirroredBoPurchaseOrders)
      .where(eq(mirroredBoPurchaseOrders.tenantId, params.tenantId))
      .orderBy(desc(mirroredBoPurchaseOrders.documentDate))
      .limit(1);
    mirrorMax = row?.documentDate ?? null;
  } else if (params.resource === "stock_adjustments") {
    const [row] = await db
      .select({ documentDate: mirroredBoStockAdjustments.documentDate })
      .from(mirroredBoStockAdjustments)
      .where(eq(mirroredBoStockAdjustments.tenantId, params.tenantId))
      .orderBy(desc(mirroredBoStockAdjustments.documentDate))
      .limit(1);
    mirrorMax = row?.documentDate ?? null;
  } else if (params.resource === "inventory_counts") {
    const [row] = await db
      .select({ documentDate: mirroredBoInventoryCounts.documentDate })
      .from(mirroredBoInventoryCounts)
      .where(eq(mirroredBoInventoryCounts.tenantId, params.tenantId))
      .orderBy(desc(mirroredBoInventoryCounts.documentDate))
      .limit(1);
    mirrorMax = row?.documentDate ?? null;
  } else {
    const kind =
      params.resource === "timeclock" ? "timeclock_row" : "timecard";
    const [row] = await db
      .select({ clockInAt: mirroredBoTimecards.clockInAt })
      .from(mirroredBoTimecards)
      .where(
        and(
          eq(mirroredBoTimecards.tenantId, params.tenantId),
          eq(mirroredBoTimecards.kind, kind),
        ),
      )
      .orderBy(desc(mirroredBoTimecards.clockInAt))
      .limit(1);
    mirrorMax = row?.clockInAt ?? null;
  }

  let watermark = cursor?.watermarkAt ?? null;
  if (mirrorMax && (!watermark || mirrorMax > watermark)) {
    watermark = mirrorMax;
  }

  if (watermark) {
    return {
      watermarkAt: watermark,
      resumed: true,
      sinceMs: watermark.getTime() - RESUME_OVERLAP_MS,
    };
  }

  return { watermarkAt: null, resumed: false, sinceMs: null };
}

async function loadExistingByExternalId(params: {
  tenantId: string;
  resource: BoSyncResource;
  externalIds: string[];
}): Promise<Map<string, { raw: unknown; hasLines: boolean }>> {
  const db = getDb();
  const map = new Map<string, { raw: unknown; hasLines: boolean }>();
  if (!params.externalIds.length) return map;

  for (const batch of chunk(params.externalIds, 200)) {
    if (params.resource === "purchase_orders") {
      const rows = await db
        .select({
          externalId: mirroredBoPurchaseOrders.externalId,
          raw: mirroredBoPurchaseOrders.raw,
          lines: mirroredBoPurchaseOrders.lines,
        })
        .from(mirroredBoPurchaseOrders)
        .where(
          and(
            eq(mirroredBoPurchaseOrders.tenantId, params.tenantId),
            inArray(mirroredBoPurchaseOrders.externalId, batch),
          ),
        );
      for (const r of rows) {
        const body = asRecord(r.raw);
        const lines = Array.isArray(r.lines) ? r.lines : [];
        const normalized = lines.some(
          (ln) =>
            ln &&
            typeof ln === "object" &&
            (ln as Record<string, unknown>).quantityRaw != null,
        );
        map.set(r.externalId, {
          raw: r.raw,
          hasLines: (() => {
            if (!normalized) {
              return (
                (Array.isArray(body?.landedCosts) ||
                  Array.isArray(body?.items)) &&
                lines.length === 0
              );
            }
            const sample = lines.find(
              (ln) =>
                ln &&
                typeof ln === "object" &&
                (ln as Record<string, unknown>).amountRaw != null,
            ) as Record<string, unknown> | undefined;
            if (!sample) return true;
            return moneyLooksLikeCentsScale(sample.amount, sample.amountRaw);
          })(),
        });
      }
    } else if (params.resource === "stock_adjustments") {
      const rows = await db
        .select({
          externalId: mirroredBoStockAdjustments.externalId,
          raw: mirroredBoStockAdjustments.raw,
          lines: mirroredBoStockAdjustments.lines,
        })
        .from(mirroredBoStockAdjustments)
        .where(
          and(
            eq(mirroredBoStockAdjustments.tenantId, params.tenantId),
            inArray(mirroredBoStockAdjustments.externalId, batch),
          ),
        );
      for (const r of rows) {
        const lines = Array.isArray(r.lines) ? r.lines : [];
        const sample = lines.find(
          (ln) =>
            ln &&
            typeof ln === "object" &&
            ((ln as Record<string, unknown>).costRaw != null ||
              (ln as Record<string, unknown>).amountRaw != null),
        ) as Record<string, unknown> | undefined;
        const scaled = sample
          ? moneyLooksLikeCentsScale(
              sample.cost ?? sample.amount,
              sample.costRaw ?? sample.amountRaw,
            )
          : false;
        const body = asRecord(r.raw);
        // Re-enrich when detail header fields (merchantName/comment) never landed.
        const hasHeader =
          Boolean(asString(body?.merchantName)) ||
          Boolean(asString(body?.comment)) ||
          Boolean(asString(body?.employeeName));
        map.set(r.externalId, {
          raw: r.raw,
          hasLines: Boolean(sample) && scaled && hasHeader,
        });
      }
    } else if (params.resource === "inventory_counts") {
      const rows = await db
        .select({
          externalId: mirroredBoInventoryCounts.externalId,
          raw: mirroredBoInventoryCounts.raw,
          lines: mirroredBoInventoryCounts.lines,
          employeeName: mirroredBoInventoryCounts.employeeName,
        })
        .from(mirroredBoInventoryCounts)
        .where(
          and(
            eq(mirroredBoInventoryCounts.tenantId, params.tenantId),
            inArray(mirroredBoInventoryCounts.externalId, batch),
          ),
        );
      for (const r of rows) {
        const lines = Array.isArray(r.lines) ? r.lines : [];
        const hasExpectedRaw = lines.some(
          (ln) =>
            ln &&
            typeof ln === "object" &&
            (ln as Record<string, unknown>).expectedRaw != null,
        );
        const body = asRecord(r.raw);
        const hasMerchant =
          Boolean(r.employeeName) ||
          Boolean(asString(body?.merchantName)) ||
          Boolean(asString(body?.employeeName));
        map.set(r.externalId, {
          raw: r.raw,
          // Re-enrich until lines are normalized and merchantName landed.
          hasLines: hasExpectedRaw && lines.length > 0 && hasMerchant,
        });
      }
    } else {
      const kind =
        params.resource === "timeclock" ? "timeclock_row" : "timecard";
      const rows = await db
        .select({
          externalId: mirroredBoTimecards.externalId,
          raw: mirroredBoTimecards.raw,
        })
        .from(mirroredBoTimecards)
        .where(
          and(
            eq(mirroredBoTimecards.tenantId, params.tenantId),
            eq(mirroredBoTimecards.kind, kind),
            inArray(mirroredBoTimecards.externalId, batch),
          ),
        );
      for (const r of rows) {
        const body = asRecord(r.raw);
        map.set(r.externalId, {
          raw: r.raw,
          hasLines:
            params.resource === "timeclock"
              ? Boolean(body)
              : Array.isArray(body?.historyEvents),
        });
      }
    }
  }
  return map;
}

const LIST_SIG_KEY = "__boListSig";

function withListSig(
  resource: BoSyncResource,
  listRow: BoJson,
  detail: BoJson,
): BoJson {
  return {
    ...detail,
    [LIST_SIG_KEY]: listSignature(resource, listRow),
  };
}

function shouldSkipUnchanged(params: {
  forceFull: boolean;
  enrich: boolean;
  resource: BoSyncResource;
  listRow: BoJson;
  existing: { raw: unknown; hasLines: boolean } | undefined;
}): boolean {
  if (params.forceFull || !params.existing) return false;
  const existingRaw = asRecord(params.existing.raw);
  if (!existingRaw) return false;
  const nextSig = listSignature(params.resource, params.listRow);
  const prevSig =
    asString(existingRaw[LIST_SIG_KEY]) ??
    listSignature(params.resource, existingRaw);
  if (nextSig !== prevSig) return false;
  // List match: skip when enrich is off, or we already pulled detail once.
  if (!params.enrich) return true;
  return params.existing.hasLines;
}

function bumpWatermark(current: Date | null, next: Date | null): Date | null {
  if (!next) return current;
  if (!current || next > current) return next;
  return current;
}

export async function pullLoyverseBackoffice(params: {
  tenantId: string;
  connectionId: string;
  resources?: BoSyncResource[];
  enrichDetails?: boolean;
  /** Resume from watermark (default true). */
  resume?: boolean;
  /** Ignore watermarks; re-fetch + re-enrich everything. */
  forceFull?: boolean;
  onProgress?: (p: BoSyncProgress) => void | Promise<void>;
}): Promise<{
  ok: boolean;
  message: string;
  resumed: boolean;
  forceFull: boolean;
  stats: Record<string, number>;
}> {
  if (!isLoyverseBackofficeConfigured()) {
    return {
      ok: false,
      message:
        "Configura LOYVERSE_EMAIL y LOYVERSE_PASSWORD (secretos / env) para sincronizar Back Office.",
      resumed: false,
      forceFull: Boolean(params.forceFull),
      stats: {},
    };
  }

  const resources = params.resources?.length
    ? params.resources
    : ([
        "purchase_orders",
        "stock_adjustments",
        "inventory_counts",
        "timecards",
        "timeclock",
      ] as BoSyncResource[]);
  const enrich = params.enrichDetails !== false;
  const forceFull = Boolean(params.forceFull);
  const resume = forceFull ? false : params.resume !== false;
  const emit = async (p: BoSyncProgress) => {
    await params.onProgress?.(p);
  };

  const db = getDb();
  const runId = randomUUID();
  await db.insert(syncRuns).values({
    id: runId,
    tenantId: params.tenantId,
    connectionId: params.connectionId,
    kind: forceFull ? "backoffice_full" : "backoffice",
    status: "running",
    startedAt: new Date(),
  });

  const stats: Record<string, number> = {
    purchase_orders: 0,
    purchase_orders_skipped: 0,
    stock_adjustments: 0,
    stock_adjustments_skipped: 0,
    inventory_counts: 0,
    inventory_counts_skipped: 0,
    timecards: 0,
    timecards_skipped: 0,
    timeclock: 0,
    timeclock_skipped: 0,
  };

  let anyResumed = false;

  try {
    const session = await ensureBoSession();
    await emit({
      resource: "all",
      phase: "start",
      message: `Back Office sesión OK (${session.emailHint})${
        forceFull
          ? " · re-sync completo"
          : resume
            ? " · incremental"
            : ""
      }`,
    });

    if (resources.includes("purchase_orders")) {
      const wm = await resolveBoWatermark({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "purchase_orders",
        resume,
        forceFull,
      });
      if (wm.resumed) anyResumed = true;
      await emit({
        resource: "purchase_orders",
        phase: "start",
        message: wm.resumed
          ? `Órdenes de compra (incremental desde ${wm.watermarkAt?.toISOString() ?? "?"})…`
          : "Descargando órdenes de compra…",
      });
      const list = await listPurchaseOrders();
      const extIds = list.rows
        .map((row) => pickExternalId(row, "id", "orderId", "uuid"))
        .filter((x): x is string => Boolean(x));
      const existing = await loadExistingByExternalId({
        tenantId: params.tenantId,
        resource: "purchase_orders",
        externalIds: extIds,
      });
      const values = [];
      let maxWm: Date | null = wm.watermarkAt;
      for (const row of list.rows) {
        const ext = pickExternalId(row, "id", "orderId", "uuid");
        if (!ext) continue;
        const docDate =
          asDate(row.poDate) ??
          asDate(row.poDateTS) ??
          asDate(row.orderDate) ??
          asDate(row.date) ??
          asDate(row.createdAt);
        maxWm = bumpWatermark(maxWm, docDate);
        if (
          shouldSkipUnchanged({
            forceFull,
            enrich,
            resource: "purchase_orders",
            listRow: row,
            existing: existing.get(ext),
          })
        ) {
          stats.purchase_orders_skipped += 1;
          continue;
        }
        let detail = row;
        if (enrich) {
          try {
            const d = await getPurchaseOrderDetail(ext);
            detail = mergePurchaseOrderDetail(row, d.json);
          } catch {
            /* keep list row */
          }
        }
        const store = storeFields(detail);
        const supplier =
          asRecord(detail.supplier) ?? asRecord(detail.provider);
        const landedCosts = asArray(detail.landedCosts)
          .map((x) => asRecord(x))
          .filter((x): x is BoJson => Boolean(x));
        values.push({
          id: stableId("bo_po", params.tenantId, ext),
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          documentNumber: asString(detail.order) ?? asString(detail.number),
          status: asString(detail.status) ?? asString(detail.state),
          ...store,
          storeAddress: asString(detail.storeAddress),
          storePhone: asString(detail.storePhone),
          note:
            asString(detail.comment) ??
            asString(detail.notes) ??
            asString(detail.note),
          documentDate:
            asDate(detail.poDate) ??
            asDate(detail.poDateTS) ??
            asDate(detail.orderDate) ??
            asDate(detail.date) ??
            asDate(detail.createdAt) ??
            asDate(detail.created),
          supplierExternalId:
            pickExternalId(detail, "supplierId") ??
            (supplier ? pickExternalId(supplier, "id") : null),
          supplierName:
            asString(detail.supplierName) ??
            asString(detail.supplier) ??
            (supplier ? asString(supplier.name) : null),
          expectedAt:
            asDate(detail.expectedDate) ??
            asDate(detail.expectedDateTS) ??
            asDate(detail.expectedOn),
          completedAt: asDate(detail.completedDate),
          // Money = integer cents ÷100; qty received = milli ÷1000.
          totalAmount:
            boMoneyStr(detail.total) ??
            boMoneyStr(detail.totalAmount) ??
            boMoneyStr(detail.amount) ??
            boMoneyStr(detail.sum),
          receivedTotal: boQtyStr(detail.receivedTotal),
          receivedCurrent: boQtyStr(detail.receivedCurrent),
          amountItems: boMoneyStr(detail.amountItems),
          amountLandedCost: boMoneyStr(detail.amountLandedCost),
          expired: asBool(detail.expired),
          merchantName: asString(detail.merchantName),
          merchantEmail: asString(detail.merchantEmail),
          landedCosts: landedCosts.map((lc) => normalizeLandedCost(lc)),
          lines: lineArray(detail).map((ln) => normalizePoLine(ln)),
          raw: withListSig("purchase_orders", row, detail),
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      for (const batch of chunk(values, 50)) {
        if (!batch.length) continue;
        await db
          .insert(mirroredBoPurchaseOrders)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              mirroredBoPurchaseOrders.tenantId,
              mirroredBoPurchaseOrders.externalId,
            ],
            set: {
              documentNumber: sql`excluded.document_number`,
              status: sql`excluded.status`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              storeAddress: sql`excluded.store_address`,
              storePhone: sql`excluded.store_phone`,
              note: sql`excluded.note`,
              documentDate: sql`excluded.document_date`,
              supplierExternalId: sql`excluded.supplier_external_id`,
              supplierName: sql`excluded.supplier_name`,
              expectedAt: sql`excluded.expected_at`,
              completedAt: sql`excluded.completed_at`,
              totalAmount: sql`excluded.total_amount`,
              receivedTotal: sql`excluded.received_total`,
              receivedCurrent: sql`excluded.received_current`,
              amountItems: sql`excluded.amount_items`,
              amountLandedCost: sql`excluded.amount_landed_cost`,
              expired: sql`excluded.expired`,
              merchantName: sql`excluded.merchant_name`,
              merchantEmail: sql`excluded.merchant_email`,
              landedCosts: sql`excluded.landed_costs`,
              lines: sql`excluded.lines`,
              raw: sql`excluded.raw`,
              connectionId: sql`excluded.connection_id`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
        stats.purchase_orders += batch.length;
      }
      await upsertBoCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "purchase_orders",
        watermarkAt: maxWm ?? new Date(),
      });
      await emit({
        resource: "purchase_orders",
        phase: "done",
        upserted: stats.purchase_orders,
        skipped: stats.purchase_orders_skipped,
        message: `Órdenes de compra: ${stats.purchase_orders} upserts · ${stats.purchase_orders_skipped} sin cambios`,
      });
    }

    if (resources.includes("stock_adjustments")) {
      const wm = await resolveBoWatermark({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "stock_adjustments",
        resume,
        forceFull,
      });
      if (wm.resumed) anyResumed = true;
      await emit({
        resource: "stock_adjustments",
        phase: "start",
        message: wm.resumed
          ? `Ajustes (incremental desde ${wm.watermarkAt?.toISOString() ?? "?"})…`
          : "Descargando ajustes de stock…",
      });
      const list = await listStockAdjustments();
      const extIds = list.rows
        .map((row) => pickExternalId(row, "id", "orderId", "uuid"))
        .filter((x): x is string => Boolean(x));
      const existing = await loadExistingByExternalId({
        tenantId: params.tenantId,
        resource: "stock_adjustments",
        externalIds: extIds,
      });
      const values = [];
      let maxWm: Date | null = wm.watermarkAt;
      for (const row of list.rows) {
        const ext = pickExternalId(row, "id", "orderId", "uuid");
        if (!ext) continue;
        maxWm = bumpWatermark(
          maxWm,
          asDate(row.date) ?? asDate(row.createdAt) ?? asDate(row.created),
        );
        if (
          shouldSkipUnchanged({
            forceFull,
            enrich,
            resource: "stock_adjustments",
            listRow: row,
            existing: existing.get(ext),
          })
        ) {
          stats.stock_adjustments_skipped += 1;
          continue;
        }
        let detail: BoJson = { ...row };
        if (enrich) {
          try {
            const d = await getStockAdjustmentDetail(ext);
            detail = mergeStockAdjustmentDetail(row, d.json);
          } catch {
            /* keep list */
          }
        }
        const store = storeFields(detail);
        const emp = asRecord(detail.employee) ?? asRecord(detail.merchant);
        values.push({
          id: stableId("bo_adj", params.tenantId, ext),
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          documentNumber:
            asString(detail.order) ??
            asString(detail.number) ??
            asString(detail.code),
          status: asString(detail.status) ?? asString(detail.state),
          ...store,
          note:
            asString(detail.comment) ??
            asString(detail.notes) ??
            asString(detail.note),
          documentDate:
            asDate(detail.date) ??
            asDate(detail.createdAt) ??
            asDate(detail.created),
          reason: asString(detail.reason) ?? asString(detail.reasonName),
          quantityAdjusted: boQtyStr(detail.quantityAdjusted),
          employeeExternalId:
            pickExternalId(detail, "employeeId", "merchantId") ??
            (emp ? pickExternalId(emp, "id") : null) ??
            (detail.merchantId != null ? String(detail.merchantId) : null),
          employeeName:
            asString(detail.merchantName) ??
            asString(detail.employeeName) ??
            (emp ? asString(emp.name) : null),
          ...(() => {
            const normalized = lineArray(detail).map((ln) =>
              normalizeAdjLine(ln),
            );
            const sum = sumNormalizedLineAmounts(normalized);
            return {
              lines: normalized,
              totalAmount: sum == null ? null : String(sum),
            };
          })(),
          raw: withListSig("stock_adjustments", row, detail),
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      for (const batch of chunk(values, 50)) {
        if (!batch.length) continue;
        await db
          .insert(mirroredBoStockAdjustments)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              mirroredBoStockAdjustments.tenantId,
              mirroredBoStockAdjustments.externalId,
            ],
            set: {
              documentNumber: sql`excluded.document_number`,
              status: sql`excluded.status`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              note: sql`excluded.note`,
              documentDate: sql`excluded.document_date`,
              reason: sql`excluded.reason`,
              quantityAdjusted: sql`excluded.quantity_adjusted`,
              totalAmount: sql`excluded.total_amount`,
              employeeExternalId: sql`excluded.employee_external_id`,
              employeeName: sql`excluded.employee_name`,
              lines: sql`excluded.lines`,
              raw: sql`excluded.raw`,
              connectionId: sql`excluded.connection_id`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
        stats.stock_adjustments += batch.length;
      }
      await upsertBoCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "stock_adjustments",
        watermarkAt: maxWm ?? new Date(),
      });
      await emit({
        resource: "stock_adjustments",
        phase: "done",
        upserted: stats.stock_adjustments,
        skipped: stats.stock_adjustments_skipped,
        message: `Ajustes de stock: ${stats.stock_adjustments} upserts · ${stats.stock_adjustments_skipped} sin cambios`,
      });
    }

    if (resources.includes("inventory_counts")) {
      const wm = await resolveBoWatermark({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "inventory_counts",
        resume,
        forceFull,
      });
      if (wm.resumed) anyResumed = true;
      await emit({
        resource: "inventory_counts",
        phase: "start",
        message: wm.resumed
          ? `Recuentos (incremental desde ${wm.watermarkAt?.toISOString() ?? "?"})…`
          : "Descargando recuentos…",
      });
      const list = await listInventoryCounts();
      const extIds = list.rows
        .map((row) => pickExternalId(row, "id", "orderId", "uuid"))
        .filter((x): x is string => Boolean(x));
      const existing = await loadExistingByExternalId({
        tenantId: params.tenantId,
        resource: "inventory_counts",
        externalIds: extIds,
      });
      const values = [];
      let maxWm: Date | null = wm.watermarkAt;
      for (const row of list.rows) {
        const ext = pickExternalId(row, "id", "orderId", "uuid");
        if (!ext) continue;
        maxWm = bumpWatermark(
          maxWm,
          asDate(row.date) ?? asDate(row.createdAt) ?? asDate(row.created),
        );
        if (
          shouldSkipUnchanged({
            forceFull,
            enrich,
            resource: "inventory_counts",
            listRow: row,
            existing: existing.get(ext),
          })
        ) {
          stats.inventory_counts_skipped += 1;
          continue;
        }
        let detail: BoJson = { ...row };
        if (enrich) {
          try {
            const d = await getInventoryCountDetail(ext);
            detail = mergeInventoryCountDetail(row, d.json);
          } catch {
            /* keep list */
          }
        }
        const store = storeFields(detail);
        const emp = asRecord(detail.employee) ?? asRecord(detail.merchant);
        values.push({
          id: stableId("bo_cnt", params.tenantId, ext),
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          documentNumber:
            asString(detail.orderNo) ??
            asString(detail.code) ??
            asString(detail.number),
          status: asString(detail.status) ?? asString(detail.state),
          ...store,
          note:
            asString(detail.comment) ??
            asString(detail.notes) ??
            asString(detail.note),
          documentDate:
            asDate(detail.date) ??
            asDate(detail.createdAt) ??
            asDate(detail.created),
          reconciledAt: asDate(detail.reconciled),
          countType: asString(detail.type) ?? asString(detail.countType),
          employeeExternalId:
            pickExternalId(detail, "employeeId", "merchantId") ??
            (emp ? pickExternalId(emp, "id") : null) ??
            (detail.merchantId != null ? String(detail.merchantId) : null),
          employeeName:
            asString(detail.merchantName) ??
            asString(detail.employeeName) ??
            (emp ? asString(emp.name) : null),
          ...(() => {
            const normalized = lineArray(detail).map((ln) =>
              normalizeCountLine(ln),
            );
            const sum = sumNormalizedLineAmounts(normalized);
            return {
              lines: normalized,
              totalAmount: sum == null ? null : String(sum),
            };
          })(),
          raw: withListSig("inventory_counts", row, detail),
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      for (const batch of chunk(values, 50)) {
        if (!batch.length) continue;
        await db
          .insert(mirroredBoInventoryCounts)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              mirroredBoInventoryCounts.tenantId,
              mirroredBoInventoryCounts.externalId,
            ],
            set: {
              documentNumber: sql`excluded.document_number`,
              status: sql`excluded.status`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              note: sql`excluded.note`,
              documentDate: sql`excluded.document_date`,
              reconciledAt: sql`excluded.reconciled_at`,
              countType: sql`excluded.count_type`,
              totalAmount: sql`excluded.total_amount`,
              employeeExternalId: sql`excluded.employee_external_id`,
              employeeName: sql`excluded.employee_name`,
              lines: sql`excluded.lines`,
              raw: sql`excluded.raw`,
              connectionId: sql`excluded.connection_id`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
        stats.inventory_counts += batch.length;
      }
      await upsertBoCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "inventory_counts",
        watermarkAt: maxWm ?? new Date(),
      });
      await emit({
        resource: "inventory_counts",
        phase: "done",
        upserted: stats.inventory_counts,
        skipped: stats.inventory_counts_skipped,
        message: `Recuentos: ${stats.inventory_counts} upserts · ${stats.inventory_counts_skipped} sin cambios`,
      });
    }

    if (resources.includes("timecards")) {
      const wm = await resolveBoWatermark({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "timecards",
        resume,
        forceFull,
      });
      if (wm.resumed) anyResumed = true;
      const listParams =
        wm.sinceMs != null
          ? { startDate: wm.sinceMs, endDate: Date.now() }
          : undefined;
      await emit({
        resource: "timecards",
        phase: "start",
        message: wm.resumed
          ? `Ponches (incremental desde ${new Date(wm.sinceMs!).toISOString()})…`
          : "Descargando ponches (timecards)…",
      });
      const list = await listTimecards(listParams);
      const extIds = list.rows
        .map((row) => pickExternalId(row, "id", "timecardId", "uuid"))
        .filter((x): x is string => Boolean(x));
      const existing = await loadExistingByExternalId({
        tenantId: params.tenantId,
        resource: "timecards",
        externalIds: extIds,
      });
      const values = [];
      let maxWm: Date | null = wm.watermarkAt;
      for (const row of list.rows) {
        const ext = pickExternalId(row, "id", "timecardId", "uuid");
        if (!ext) continue;
        maxWm = bumpWatermark(
          maxWm,
          asDate(row.clockIn) ?? asDate(row.start) ?? asDate(row.startDate),
        );
        if (
          shouldSkipUnchanged({
            forceFull,
            enrich,
            resource: "timecards",
            listRow: row,
            existing: existing.get(ext),
          })
        ) {
          stats.timecards_skipped += 1;
          continue;
        }
        let detail: BoJson = { ...row };
        if (enrich) {
          try {
            const d = await getTimecardById(ext);
            // Live shape: { result, id, merchantName, merchantId, outletName,
            // outletId, clockIn, clockOut, historyEvents: [...] }
            const body = asRecord(d.json);
            if (body) {
              const history = asArray(body.historyEvents)
                .map((x) => asRecord(x))
                .filter((x): x is BoJson => Boolean(x));
              const first = history[0];
              detail = {
                ...detail,
                ...body,
                historyEvents: history,
                eventType:
                  asString(body.eventType) ??
                  (first ? asString(first.eventType) : null),
                editDate:
                  body.editDate ??
                  (first ? first.editDate : detail.editDate),
              };
            } else {
              const events = linesFromDetailJson(d.json);
              const first = events[0];
              if (first) {
                detail = {
                  ...detail,
                  historyEvents: events,
                  eventType: asString(first.eventType),
                  editDate: first.editDate ?? detail.editDate,
                  clockIn: detail.clockIn ?? first.clockIn,
                  clockOut: detail.clockOut ?? first.clockOut,
                };
              }
            }
          } catch {
            /* keep list */
          }
        }
        const emp = asRecord(detail.employee) ?? asRecord(detail.merchant);
        const store = storeFields(detail);
        values.push({
          id: stableId("bo_tc", params.tenantId, ext, "timecard"),
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          kind: "timecard" as const,
          employeeExternalId:
            pickExternalId(detail, "employeeId", "merchantId") ??
            (emp ? pickExternalId(emp, "id") : null) ??
            (detail.merchantId != null ? String(detail.merchantId) : null),
          employeeName:
            asString(detail.employeeName) ??
            asString(detail.merchantName) ??
            (emp ? asString(emp.name) : null),
          storeExternalId:
            store.storeExternalId ??
            (detail.outletId != null ? String(detail.outletId) : null),
          storeName: store.storeName ?? asString(detail.outletName),
          clockInAt:
            asDate(detail.clockIn) ??
            asDate(detail.start) ??
            asDate(detail.startDate) ??
            asDate(detail.from),
          clockOutAt:
            asDate(detail.clockOut) ??
            asDate(detail.end) ??
            asDate(detail.endDate) ??
            asDate(detail.to),
          durationHours: hoursFromBoDuration(detail),
          eventType: asString(detail.eventType),
          isOpened: asBool(detail.isOpened),
          isOutsideOfRange: asBool(detail.isOutsideOfRange),
          editedAt: asDate(detail.editDate) ?? asDate(detail.editedAt),
          note: asString(detail.comment) ?? asString(detail.notes),
          raw: withListSig("timecards", row, detail),
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      for (const batch of chunk(values, 50)) {
        if (!batch.length) continue;
        await db
          .insert(mirroredBoTimecards)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              mirroredBoTimecards.tenantId,
              mirroredBoTimecards.externalId,
              mirroredBoTimecards.kind,
            ],
            set: {
              employeeExternalId: sql`excluded.employee_external_id`,
              employeeName: sql`excluded.employee_name`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              clockInAt: sql`excluded.clock_in_at`,
              clockOutAt: sql`excluded.clock_out_at`,
              durationHours: sql`excluded.duration_hours`,
              eventType: sql`excluded.event_type`,
              isOpened: sql`excluded.is_opened`,
              isOutsideOfRange: sql`excluded.is_outside_of_range`,
              editedAt: sql`excluded.edited_at`,
              note: sql`excluded.note`,
              raw: sql`excluded.raw`,
              connectionId: sql`excluded.connection_id`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
        stats.timecards += batch.length;
      }
      await upsertBoCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "timecards",
        watermarkAt: maxWm ?? new Date(),
      });
      await emit({
        resource: "timecards",
        phase: "done",
        upserted: stats.timecards,
        skipped: stats.timecards_skipped,
        message: `Ponches: ${stats.timecards} upserts · ${stats.timecards_skipped} sin cambios`,
      });
    }

    if (resources.includes("timeclock")) {
      const wm = await resolveBoWatermark({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "timeclock",
        resume,
        forceFull,
      });
      if (wm.resumed) anyResumed = true;
      const listParams =
        wm.sinceMs != null
          ? { startDate: wm.sinceMs, endDate: Date.now() }
          : undefined;
      await emit({
        resource: "timeclock",
        phase: "start",
        message: wm.resumed
          ? `Horas (incremental desde ${new Date(wm.sinceMs!).toISOString()})…`
          : "Descargando horas (timeclock)…",
      });
      const list = await listTimeclockReport(listParams);
      const extIds = list.rows.map((row, idx) => {
        return (
          pickExternalId(row, "id", "employeeId", "merchantId", "uuid") ??
          `row_${idx}_${asString(row.name) ?? "x"}`
        );
      });
      const existing = await loadExistingByExternalId({
        tenantId: params.tenantId,
        resource: "timeclock",
        externalIds: extIds,
      });
      const values = [];
      let maxWm: Date | null = wm.watermarkAt;
      for (let idx = 0; idx < list.rows.length; idx++) {
        const row = list.rows[idx]!;
        const ext =
          pickExternalId(row, "id", "employeeId", "merchantId", "uuid") ??
          `row_${idx}_${asString(row.name) ?? "x"}`;
        maxWm = bumpWatermark(
          maxWm,
          asDate(row.startDate) ?? asDate(row.from) ?? asDate(row.clockIn),
        );
        if (
          shouldSkipUnchanged({
            forceFull,
            enrich: false,
            resource: "timeclock",
            listRow: row,
            existing: existing.get(ext),
          })
        ) {
          stats.timeclock_skipped += 1;
          continue;
        }
        const emp = asRecord(row.employee) ?? asRecord(row.merchant);
        const store = storeFields(row);
        values.push({
          id: stableId("bo_tcl", params.tenantId, ext, "timeclock_row"),
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          kind: "timeclock_row" as const,
          employeeExternalId:
            pickExternalId(row, "employeeId", "merchantId") ??
            (emp ? pickExternalId(emp, "id") : null),
          employeeName:
            asString(row.employeeName) ??
            asString(row.name) ??
            (emp ? asString(emp.name) : null),
          ...store,
          clockInAt: asDate(row.startDate) ?? asDate(row.from),
          clockOutAt: asDate(row.endDate) ?? asDate(row.to),
          durationHours: hoursFromBoDuration(row),
          eventType: asString(row.eventType),
          isOpened: asBool(row.isOpened),
          isOutsideOfRange: asBool(row.isOutsideOfRange),
          editedAt: asDate(row.editDate) ?? asDate(row.editedAt),
          note: asString(row.comment) ?? asString(row.notes),
          raw: withListSig("timeclock", row, row),
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      for (const batch of chunk(values, 50)) {
        if (!batch.length) continue;
        await db
          .insert(mirroredBoTimecards)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              mirroredBoTimecards.tenantId,
              mirroredBoTimecards.externalId,
              mirroredBoTimecards.kind,
            ],
            set: {
              employeeExternalId: sql`excluded.employee_external_id`,
              employeeName: sql`excluded.employee_name`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              clockInAt: sql`excluded.clock_in_at`,
              clockOutAt: sql`excluded.clock_out_at`,
              durationHours: sql`excluded.duration_hours`,
              eventType: sql`excluded.event_type`,
              isOpened: sql`excluded.is_opened`,
              isOutsideOfRange: sql`excluded.is_outside_of_range`,
              editedAt: sql`excluded.edited_at`,
              note: sql`excluded.note`,
              raw: sql`excluded.raw`,
              connectionId: sql`excluded.connection_id`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
        stats.timeclock += batch.length;
      }
      await upsertBoCursor({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        resource: "timeclock",
        watermarkAt: maxWm ?? new Date(),
      });
      await emit({
        resource: "timeclock",
        phase: "done",
        upserted: stats.timeclock,
        skipped: stats.timeclock_skipped,
        message: `Horas (timeclock): ${stats.timeclock} upserts · ${stats.timeclock_skipped} sin cambios`,
      });
    }

    const skippedTotal =
      stats.purchase_orders_skipped +
      stats.stock_adjustments_skipped +
      stats.inventory_counts_skipped +
      stats.timecards_skipped +
      stats.timeclock_skipped;
    const upsertedTotal =
      stats.purchase_orders +
      stats.stock_adjustments +
      stats.inventory_counts +
      stats.timecards +
      stats.timeclock;
    const modeLabel = forceFull
      ? "completo"
      : anyResumed
        ? "incremental"
        : "inicial";
    const message = `Back Office ${modeLabel}: ${upsertedTotal} upserts · ${skippedTotal} sin cambios (PO ${stats.purchase_orders}/${stats.purchase_orders_skipped}, ajustes ${stats.stock_adjustments}/${stats.stock_adjustments_skipped}, recuentos ${stats.inventory_counts}/${stats.inventory_counts_skipped}, ponches ${stats.timecards}/${stats.timecards_skipped}, horas ${stats.timeclock}/${stats.timeclock_skipped})`;
    await db
      .update(syncRuns)
      .set({ status: "ok", finishedAt: new Date(), stats, error: null })
      .where(eq(syncRuns.id, runId));
    await emit({ resource: "all", phase: "done", message });
    return {
      ok: true,
      message,
      resumed: anyResumed,
      forceFull,
      stats,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : "error Back Office";
    await db
      .update(syncRuns)
      .set({ status: "error", finishedAt: new Date(), stats, error: message })
      .where(eq(syncRuns.id, runId));
    await emit({ resource: "all", phase: "error", message });
    return {
      ok: false,
      message,
      resumed: anyResumed,
      forceFull,
      stats,
    };
  }
}
