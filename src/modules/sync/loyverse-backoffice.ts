/**
 * Pull Loyverse Back Office resources → Postgres mirrors (upsert, no deletes).
 *
 * Incremental by default: every listed document is compared, and detail is
 * fetched for new, changed, open and recent ones. forceFull re-reads all.
 */
import { and, asc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  mirroredBoInventoryCounts,
  mirroredBoPurchaseOrders,
  mirroredBoStockAdjustments,
  mirroredBoTimecards,
} from "@/lib/db/schema";
import { isLoyverseBackofficeConfigured } from "@/lib/env";
import {
  LOYVERSE_BO_DEFAULT_SINCE,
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
  type BoListResult,
  asArray,
  asNumber,
  asRecord,
  asString,
  boFailure,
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
import {
  LIST_SIG_KEY,
  SIG_PREFIX,
  decideBoFetch,
  isOpenDocument,
  listSignature,
  pickRecheck,
  sameDocument,
  type BoSyncResource,
} from "./bo-policy";
import {
  TIMECARD_LOOKBACK_MS,
  decodeCoverage,
  encodeCoverage,
  nextWatermark,
  planWindow,
} from "./sync-policy";
import { readCursor, stableId, startSyncTracker, syncErrorMessage, writeCursor } from "./sync-run";
import {
  describeCounts,
  emptyCounts,
  getSyncBlock,
  totalCounts,
  type SyncSummary,
} from "./sync-summary";

export { LOYVERSE_BO_DEFAULT_SINCE, type BoSyncResource };

export const BO_RESOURCES: BoSyncResource[] = [
  "purchase_orders",
  "stock_adjustments",
  "inventory_counts",
  "timecards",
  "timeclock",
];

export type BoSyncProgress = {
  resource: BoSyncResource | "all";
  phase: "start" | "page" | "done" | "error";
  upserted?: number;
  skipped?: number;
  message: string;
};

type Period = { startDate: number; endDate: number };

/** Read-only access to Back Office; injectable for tests. */
export type BoSource = {
  connect: () => Promise<unknown>;
  list: (resource: BoSyncResource, period?: Period) => Promise<BoListResult>;
  detail: (resource: BoSyncResource, id: string) => Promise<{ json: unknown }>;
};

const liveSource: BoSource = {
  connect: () => ensureBoSession(),
  list: (resource, period) => {
    switch (resource) {
      case "purchase_orders":
        return listPurchaseOrders();
      case "stock_adjustments":
        return listStockAdjustments();
      case "inventory_counts":
        return listInventoryCounts();
      case "timecards":
        return listTimecards(period);
      case "timeclock":
        return listTimeclockReport(period);
    }
  },
  detail: (resource, id) => {
    switch (resource) {
      case "purchase_orders":
        return getPurchaseOrderDetail(id);
      case "stock_adjustments":
        return getStockAdjustmentDetail(id);
      case "inventory_counts":
        return getInventoryCountDetail(id);
      default:
        return getTimecardById(id);
    }
  },
};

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
  if (asNumber(row.totalHours) != null) return String(raw / 3_600_000);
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

async function loadExistingByExternalId(params: {
  tenantId: string;
  resource: BoSyncResource;
  externalIds: string[];
}): Promise<Map<string, { raw: unknown; complete: boolean }>> {
  const db = getDb();
  const map = new Map<string, { raw: unknown; complete: boolean }>();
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
          complete: (() => {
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
          complete: Boolean(sample) && scaled && hasHeader,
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
          complete: hasExpectedRaw && lines.length > 0 && hasMerchant,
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
          complete:
            params.resource === "timeclock"
              ? Boolean(body)
              : Array.isArray(body?.historyEvents),
        });
      }
    }
  }
  // A v2 signature is only stored after a successful detail fetch.
  for (const entry of map.values()) {
    const sig = asRecord(entry.raw)?.[LIST_SIG_KEY];
    if (typeof sig === "string" && sig.startsWith(SIG_PREFIX)) entry.complete = true;
  }
  return map;
}

function mergeTimecardDetail(listRow: BoJson, json: unknown): BoJson {
  // Live shape: { result, id, merchantName, merchantId, outletName,
  // outletId, clockIn, clockOut, historyEvents: [...] }
  const body = asRecord(json);
  const history = body
    ? asArray(body.historyEvents)
        .map((x) => asRecord(x))
        .filter((x): x is BoJson => Boolean(x))
    : linesFromDetailJson(json);
  const first = history[0];
  const base = body ?? {};
  return {
    ...listRow,
    ...base,
    clockIn: base.clockIn ?? listRow.clockIn ?? first?.clockIn,
    clockOut: base.clockOut ?? listRow.clockOut ?? first?.clockOut,
    historyEvents: history,
    eventType: asString(base.eventType) ?? (first ? asString(first.eventType) : null),
    editDate: base.editDate ?? (first ? first.editDate : listRow.editDate),
  };
}

function detailProblem(resource: BoSyncResource, json: unknown): string | null {
  const failure = boFailure(json);
  if (failure) return failure;
  const body = asRecord(json);
  if (resource === "purchase_orders" && !asRecord(body?.orderData)) return "detalle sin orderData";
  if (
    resource === "stock_adjustments" &&
    !asRecord(body?.adjustData) &&
    !asRecord(body?.orderData)
  ) {
    return "detalle sin adjustData";
  }
  if (resource === "inventory_counts" && !body) return "detalle vacío";
  return null;
}

type Ctx = { tenantId: string; connectionId: string };
type Stamp = { raw: BoJson; createdAt: Date; updatedAt: Date };

type SpecBase = {
  id: (row: BoJson, idx: number) => string | null;
  date: (row: BoJson) => Date | null;
  merge?: (row: BoJson, json: unknown) => BoJson;
  recheckRecent?: boolean;
};

type Spec = SpecBase & {
  save: (docs: { id: string; detail: BoJson; stamp: Stamp }[], ctx: Ctx) => Promise<void>;
};

function defineSpec<V extends object>(
  spec: SpecBase & {
    map: (detail: BoJson, ext: string, ctx: Ctx) => V;
    write: (rows: (V & Stamp)[]) => Promise<void>;
  },
): Spec {
  return {
    ...spec,
    save: (docs, ctx) =>
      spec.write(docs.map((d) => ({ ...spec.map(d.detail, d.id, ctx), ...d.stamp }))),
  };
}

const docId = (row: BoJson) => pickExternalId(row, "id", "orderId", "uuid");
const docDate = (row: BoJson) =>
  asDate(row.date) ?? asDate(row.createdAt) ?? asDate(row.created);

const SPECS: Record<BoSyncResource, Spec> = {
  purchase_orders: defineSpec({
    id: docId,
    date: (row) =>
      asDate(row.poDate) ?? asDate(row.poDateTS) ?? asDate(row.orderDate) ?? asDate(row.date) ?? asDate(row.createdAt),
    merge: mergePurchaseOrderDetail,
    recheckRecent: true,
    map: (detail, ext, { tenantId, connectionId }) => {
      const store = storeFields(detail);
      const supplier =
        asRecord(detail.supplier) ?? asRecord(detail.provider);
      const landedCosts = asArray(detail.landedCosts)
        .map((x) => asRecord(x))
        .filter((x): x is BoJson => Boolean(x));
      return {
        id: stableId("bo_po", tenantId, ext),
        tenantId: tenantId,
        connectionId: connectionId,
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
      };
    },
    write: async (batch) => {
      await getDb()
        .insert(mirroredBoPurchaseOrders)
        .values(batch)
        .onConflictDoUpdate({
          target: [mirroredBoPurchaseOrders.tenantId, mirroredBoPurchaseOrders.externalId],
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
    },
  }),
  stock_adjustments: defineSpec({
    id: docId,
    date: docDate,
    merge: mergeStockAdjustmentDetail,
    map: (detail, ext, { tenantId, connectionId }) => {
      const store = storeFields(detail);
      const emp = asRecord(detail.employee) ?? asRecord(detail.merchant);
      return {
        id: stableId("bo_adj", tenantId, ext),
        tenantId: tenantId,
        connectionId: connectionId,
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
      };
    },
    write: async (batch) => {
      await getDb()
        .insert(mirroredBoStockAdjustments)
        .values(batch)
        .onConflictDoUpdate({
          target: [mirroredBoStockAdjustments.tenantId, mirroredBoStockAdjustments.externalId],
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
    },
  }),
  inventory_counts: defineSpec({
    id: docId,
    date: docDate,
    merge: mergeInventoryCountDetail,
    map: (detail, ext, { tenantId, connectionId }) => {
      const store = storeFields(detail);
      const emp = asRecord(detail.employee) ?? asRecord(detail.merchant);
      return {
        id: stableId("bo_cnt", tenantId, ext),
        tenantId: tenantId,
        connectionId: connectionId,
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
      };
    },
    write: async (batch) => {
      await getDb()
        .insert(mirroredBoInventoryCounts)
        .values(batch)
        .onConflictDoUpdate({
          target: [mirroredBoInventoryCounts.tenantId, mirroredBoInventoryCounts.externalId],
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
    },
  }),
  timecards: defineSpec({
    id: (row) => pickExternalId(row, "id", "timecardId", "uuid"),
    date: (row) => asDate(row.clockIn) ?? asDate(row.start) ?? asDate(row.startDate) ?? asDate(row.clockOut),
    merge: mergeTimecardDetail,
    map: (detail, ext, { tenantId, connectionId }) => {
      const emp = asRecord(detail.employee) ?? asRecord(detail.merchant);
      const store = storeFields(detail);
      return {
        id: stableId("bo_tc", tenantId, ext, "timecard"),
        tenantId: tenantId,
        connectionId: connectionId,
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
      };
    },
    write: writeTimecards,
  }),
  timeclock: defineSpec({
    id: (row, idx) =>
      pickExternalId(row, "id", "employeeId", "merchantId", "uuid") ??
      `row_${idx}_${asString(row.merchantName) ?? asString(row.name) ?? "x"}`,
    date: () => null,
    map: (row, ext, { tenantId, connectionId }) => {
      const emp = asRecord(row.employee) ?? asRecord(row.merchant);
      const store = storeFields(row);
      return {
        id: stableId("bo_tcl", tenantId, ext, "timeclock_row"),
        tenantId: tenantId,
        connectionId: connectionId,
        externalId: ext,
        kind: "timeclock_row" as const,
        employeeExternalId:
          pickExternalId(row, "employeeId", "merchantId") ??
          (emp ? pickExternalId(emp, "id") : null),
        employeeName:
          asString(row.employeeName) ??
          asString(row.merchantName) ??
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
      };
    },
    write: writeTimecards,
  }),
};

async function writeTimecards(batch: (typeof mirroredBoTimecards.$inferInsert)[]) {
  await getDb()
    .insert(mirroredBoTimecards)
    .values(batch)
    .onConflictDoUpdate({
      target: [mirroredBoTimecards.tenantId, mirroredBoTimecards.externalId, mirroredBoTimecards.kind],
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
}

const label = (r: BoSyncResource) =>
  getSyncBlock("backoffice")!.tables.find((t) => t.key === r)?.label ?? r;

async function fetchDetail(source: BoSource, resource: BoSyncResource, id: string) {
  let problem = "";
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const { json } = await source.detail(resource, id);
      const bad = detailProblem(resource, json);
      if (!bad) return json;
      problem = bad;
    } catch (err) {
      problem = syncErrorMessage(err);
    }
    if (attempt === 0 && source === liveSource) {
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  throw new Error(problem);
}

async function timecardWindow(ctx: Ctx, full: boolean) {
  const db = getDb();
  const cursor = await readCursor(ctx.connectionId, "timecards");
  const mine = and(
    eq(mirroredBoTimecards.tenantId, ctx.tenantId),
    eq(mirroredBoTimecards.kind, "timecard"),
  );
  const [any] = await db
    .select({ id: mirroredBoTimecards.id })
    .from(mirroredBoTimecards)
    .where(mine)
    .limit(1);
  const [open] = await db
    .select({ at: mirroredBoTimecards.clockInAt })
    .from(mirroredBoTimecards)
    .where(and(mine, eq(mirroredBoTimecards.isOpened, true)))
    .orderBy(asc(mirroredBoTimecards.clockInAt))
    .limit(1);
  return planWindow({
    since: LOYVERSE_BO_DEFAULT_SINCE,
    full,
    watermarkAt: cursor?.watermarkAt ?? null,
    coveredFrom: decodeCoverage(cursor?.cursor),
    hasRows: Boolean(any),
    overlapMs: TIMECARD_LOOKBACK_MS,
    reopenFrom: open?.at ?? null,
  });
}

export async function pullLoyverseBackoffice(params: {
  tenantId: string;
  connectionId: string;
  resources?: BoSyncResource[];
  enrichDetails?: boolean;
  /** false is the same as forceFull. */
  resume?: boolean;
  /** Re-fetch and re-enrich everything. */
  forceFull?: boolean;
  runId?: string;
  source?: BoSource;
  onProgress?: (p: BoSyncProgress) => void | Promise<void>;
}): Promise<{
  ok: boolean;
  message: string;
  resumed: boolean;
  forceFull: boolean;
  stats: Record<string, number>;
  summary: SyncSummary;
  notes: string[];
}> {
  const forceFull = Boolean(params.forceFull) || params.resume === false;
  if (!params.source && !isLoyverseBackofficeConfigured()) {
    return {
      ok: false,
      message:
        "Configura LOYVERSE_EMAIL y LOYVERSE_PASSWORD (secretos / env) para sincronizar Back Office.",
      resumed: false,
      forceFull,
      stats: {},
      summary: {},
      notes: [],
    };
  }
  const source = params.source ?? liveSource;
  const ctx: Ctx = { tenantId: params.tenantId, connectionId: params.connectionId };
  const resources = params.resources?.length ? [...new Set(params.resources)] : BO_RESOURCES;
  const steps = resources.length;
  const emit = async (p: BoSyncProgress) => {
    await params.onProgress?.(p);
  };
  const tracker = await startSyncTracker({
    ...ctx,
    block: "backoffice",
    mode: forceFull ? "full" : "incremental",
    runId: params.runId,
  });
  const summary: SyncSummary = {};
  const notes: string[] = [];
  const errors: string[] = [];
  let resumed = false;
  let keptLocal = 0;

  const syncResource = async (resource: BoSyncResource, step: number) => {
    const spec = SPECS[resource];
    const name = label(resource);
    const c = (summary[resource] = emptyCounts());
    const enrich = params.enrichDetails !== false && Boolean(spec.merge);
    const report = (message: string, fraction?: number) =>
      tracker.progress({ message: `${name}: ${message}`, step, steps, fraction }, summary);
    await emit({ resource, phase: "start", message: `${name}: consultando…` });
    await report("consultando…");

    const cursor = await readCursor(ctx.connectionId, resource);
    if (cursor && !forceFull) resumed = true;

    let period: Period | undefined;
    let coverage: string | null = null;
    let fillingGap = false;
    if (resource === "timecards") {
      const plan = await timecardWindow(ctx, forceFull);
      period = { startDate: plan.from.getTime(), endDate: Date.now() };
      coverage = encodeCoverage(plan.coverageAfter);
      fillingGap = plan.fillingGap;
    } else if (resource === "timeclock") {
      // One total per employee, so the range must stay fixed between runs.
      period = { startDate: Date.parse(LOYVERSE_BO_DEFAULT_SINCE), endDate: Date.now() };
    }

    const list = await source.list(resource, period);
    if (!list.ok) throw new Error(list.message ?? "Back Office rechazó la consulta");

    const rows = new Map<string, BoJson>();
    list.rows.forEach((row, idx) => {
      const id = spec.id(row, idx);
      if (id) rows.set(id, row);
      else c.skipped += 1;
    });
    const existing = await loadExistingByExternalId({
      tenantId: ctx.tenantId,
      resource,
      externalIds: [...rows.keys()],
    });
    const recheck = spec.recheckRecent
      ? pickRecheck(
          [...rows].map(([id, row]) => ({
            id,
            at: spec.date(row),
            open: isOpenDocument(resource, row),
          })),
        )
      : new Set<string>();

    let seen: Date | null = null;
    const todo: [string, BoJson][] = [];
    for (const [id, row] of rows) {
      const at = spec.date(row);
      if (at && (!seen || at > seen)) seen = at;
      const prev = existing.get(id);
      const decision = decideBoFetch({
        resource,
        row,
        stored: prev?.raw,
        exists: Boolean(prev),
        complete: prev?.complete ?? false,
        full: forceFull,
        enrich,
        recheck: recheck.has(id),
      });
      if (decision === "fetch" && !(prev && spec.merge && !enrich)) {
        todo.push([id, row]);
      } else {
        // Includes list-only mode, which would wipe stored detail.
        c.skipped += 1;
        if (decision === "keep_local") keptLocal += 1;
      }
    }

    const failed: string[] = [];
    let streak = 0;
    let done = 0;
    for (const group of chunk(todo, 25)) {
      const docs: { id: string; detail: BoJson; stamp: Stamp }[] = [];
      let created = 0;
      let updated = 0;
      for (const [id, row] of group) {
        done += 1;
        await report(`revisando ${done} de ${todo.length}`, done / todo.length);
        const prev = existing.get(id);
        let detail = row;
        if (enrich) {
          try {
            detail = spec.merge!(row, await fetchDetail(source, resource, id));
            streak = 0;
          } catch (err) {
            failed.push(`${id}: ${syncErrorMessage(err)}`);
            streak += 1;
            if (streak >= 5) break;
            continue;
          }
        }
        const unchanged =
          Boolean(prev) && (prev!.complete || !enrich) && sameDocument(resource, prev!.raw, detail);
        if (unchanged) {
          c.skipped += 1;
          if (!forceFull) continue;
        } else if (prev) updated += 1;
        else created += 1;
        const now = new Date();
        docs.push({
          id,
          detail,
          stamp: {
            raw: spec.merge && !enrich ? detail : { ...detail, [LIST_SIG_KEY]: listSignature(row) },
            createdAt: now,
            updatedAt: now,
          },
        });
      }
      if (docs.length) await spec.save(docs, ctx);
      c.created += created;
      c.updated += updated;
      if (streak >= 5) break;
    }

    if (failed.length) {
      throw new Error(
        `no se pudo leer el detalle de ${failed.length} documento(s). Se conservó lo guardado. ${failed[0]}`,
      );
    }
    await writeCursor({
      ...ctx,
      resource,
      cursor: coverage,
      watermarkAt: nextWatermark(cursor?.watermarkAt ?? null, seen),
    });
    if (fillingGap) {
      notes.push(`${name}: se completó el historial pendiente desde el 01/01/2026.`);
    }
    await emit({
      resource,
      phase: "done",
      upserted: c.created + c.updated,
      skipped: c.skipped,
      message: `${name}: ${describeCounts(c)}`,
    });
  };

  try {
    await tracker.progress(
      { message: "Iniciando sesión en Back Office…", step: 0, steps },
      summary,
    );
    await source.connect();
    for (const [i, resource] of resources.entries()) {
      try {
        await syncResource(resource, i);
      } catch (err) {
        const message = `${label(resource)}: ${syncErrorMessage(err)}`;
        errors.push(message);
        await emit({ resource, phase: "error", message });
      }
    }
  } catch (err) {
    errors.push(syncErrorMessage(err, "Error de Back Office"));
  }

  if (keptLocal) {
    notes.push(`${keptLocal} documento(s) con ediciones locales se conservaron sin cambios.`);
  }
  const stats: Record<string, number> = {};
  for (const r of BO_RESOURCES) {
    const c = summary[r] ?? emptyCounts();
    stats[r] = c.created + c.updated;
    stats[`${r}_skipped`] = c.skipped;
  }
  const ok = errors.length === 0;
  const message = ok
    ? `Back Office: ${describeCounts(totalCounts(summary))}.`
    : errors.join(" | ");
  await tracker.finish({ ok, stats, summary, notes, error: ok ? undefined : message });
  await emit({ resource: "all", phase: ok ? "done" : "error", message });
  return { ok, message, resumed, forceFull, stats, summary, notes };
}
