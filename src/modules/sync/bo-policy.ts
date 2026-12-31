/** Pure change-detection rules for Back Office documents. */
import { DAY, asJson, stableJson } from "./sync-policy";

type Json = Record<string, unknown>;

export type BoSyncResource =
  | "purchase_orders"
  | "stock_adjustments"
  | "inventory_counts"
  | "timecards"
  | "timeclock";

export const LIST_SIG_KEY = "__boListSig";
export const SIG_PREFIX = "v2:";

/** Closed purchase orders this recent get their detail re-checked. */
export const RECENT_DETAIL_MS = 30 * DAY;
export const RECENT_DETAIL_LIMIT = 40;

const LEGACY_KEYS: Record<BoSyncResource, string[]> = {
  purchase_orders: ["id", "order", "status", "poDate", "expectedDate", "storeId", "receivedTotal", "receivedCurrent", "amountItems", "amountLandedCost", "amount", "expired", "comment"],
  stock_adjustments: ["id", "number", "date", "reason", "quantityAdjusted", "status", "comment"],
  inventory_counts: ["id", "code", "created", "reconciled", "outletName", "status", "comment", "merchantName"],
  timecards: ["id", "merchantName", "merchantId", "outletName", "outletId", "employeeName", "employeeId", "name", "clockIn", "clockOut", "startDate", "endDate", "from", "to", "isOpened", "isOutsideOfRange", "totalHours", "hours", "eventType"],
  timeclock: ["id", "merchantName", "merchantId", "outletName", "outletId", "employeeName", "employeeId", "name", "clockIn", "clockOut", "startDate", "endDate", "from", "to", "isOpened", "isOutsideOfRange", "totalHours", "hours", "eventType"],
};

/** Fields that depend on the queried range rather than on the document. */
const LIST_VOLATILE = new Set(["isOutsideOfRange"]);

/** Fingerprint of every field in the list row. */
export function listSignature(row: Json): string {
  const o: Json = {};
  for (const [k, v] of Object.entries(row)) {
    if (LIST_VOLATILE.has(k) || v === null || v === undefined) continue;
    o[k] = v;
  }
  return SIG_PREFIX + stableJson(o);
}

function legacySignature(resource: BoSyncResource, row: Json): string {
  const o: Json = {};
  for (const k of LEGACY_KEYS[resource]) o[k] = row[k] ?? null;
  return JSON.stringify(o);
}

function scalar(v: unknown): unknown {
  return asJson(v)?.name ?? v ?? null;
}

export function listChanged(resource: BoSyncResource, row: Json, stored: Json): boolean {
  const prev = typeof stored[LIST_SIG_KEY] === "string" ? (stored[LIST_SIG_KEY] as string) : null;
  if (prev?.startsWith(SIG_PREFIX)) return prev !== listSignature(row);
  if ((prev ?? legacySignature(resource, stored)) !== legacySignature(resource, row)) return true;
  // Fields the old fingerprint ignored.
  if (stored.__localOnly === true) return false;
  for (const k of ["supplier", "store", "outlet"]) {
    if (row[k] != null && stored[k] != null && scalar(row[k]) !== scalar(stored[k])) return true;
  }
  return false;
}

const FINAL_PO = new Set(["CLOSED", "RECEIVED", "CANCELED", "CANCELLED"]);

/** Documents still being worked on can change without touching the list row. */
export function isOpenDocument(resource: BoSyncResource, row: Json): boolean {
  const status = typeof row.status === "string" ? row.status.toUpperCase() : "";
  if (resource === "purchase_orders") return !FINAL_PO.has(status);
  if (resource === "inventory_counts") return status !== "COMPLETED";
  if (resource === "timecards") return row.isOpened === true;
  return false;
}

export type BoDecision = "skip" | "keep_local" | "fetch";

export function decideBoFetch(input: {
  resource: BoSyncResource;
  row: Json;
  stored: unknown;
  exists: boolean;
  /** Stored detail is present and in the current format. */
  complete: boolean;
  full: boolean;
  enrich: boolean;
  recheck?: boolean;
}): BoDecision {
  if (!input.exists) return "fetch";
  const stored = asJson(input.stored) ?? {};
  if (input.full) return "fetch";
  if (stored.__localOnly === true) {
    // Local edits survive until Loyverse itself changes the document.
    const prev = stored[LIST_SIG_KEY];
    return typeof prev === "string" && listChanged(input.resource, input.row, stored)
      ? "fetch"
      : "keep_local";
  }
  if (listChanged(input.resource, input.row, stored)) return "fetch";
  if (!input.enrich) return "skip";
  if (!input.complete || input.recheck || isOpenDocument(input.resource, input.row)) return "fetch";
  return "skip";
}

/** Catalog state echoed inside document lines; it drifts without edits. */
const LINE_VOLATILE = new Set(["inStock", "incoming", "deleted", "keepCount", "categoryId", "supplierId", "barcode", "divisible", "useProduction"]);

function comparable(resource: BoSyncResource, doc: Json): string {
  const o: Json = {};
  for (const [k, v] of Object.entries(doc)) {
    if (k.startsWith("__") || k === "result" || k === "lines" || LIST_VOLATILE.has(k)) continue;
    if (v === null || v === undefined) continue;
    if (k === "items" && Array.isArray(v)) {
      o[k] = v.map((line) => {
        const l = asJson(line);
        if (!l) return line;
        return Object.fromEntries(
          Object.entries(l).filter(
            ([lk, lv]) => lv != null && (resource === "inventory_counts" ? lk !== "deleted" : !LINE_VOLATILE.has(lk)),
          ),
        );
      });
    } else o[k] = v;
  }
  return stableJson(o);
}

export function sameDocument(resource: BoSyncResource, a: unknown, b: unknown): boolean {
  const x = asJson(a);
  const y = asJson(b);
  return Boolean(x && y) && comparable(resource, x!) === comparable(resource, y!);
}

/** Newest closed documents inside the re-check window. */
export function pickRecheck(
  rows: { id: string; at: Date | null; open: boolean }[],
  now: number = Date.now(),
): Set<string> {
  return new Set(
    rows
      .filter((r) => !r.open && r.at && now - r.at.getTime() <= RECENT_DETAIL_MS)
      .sort((a, b) => b.at!.getTime() - a.at!.getTime())
      .slice(0, RECENT_DETAIL_LIMIT)
      .map((r) => r.id),
  );
}
