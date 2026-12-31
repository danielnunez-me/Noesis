/** Schema-tolerant shapes for Loyverse Back Office payloads. */

export type BoJson = Record<string, unknown>;

export type BoListResult<T = BoJson> = {
  ok: boolean;
  rows: T[];
  raw: BoJson;
  message?: string;
};

export type BoSessionSnapshot = {
  cookies: string;
  xsrfToken: string | null;
  loggedInAt: string;
  emailHint: string;
};

export type BoResourceKind =
  | "purchase_orders"
  | "stock_adjustments"
  | "inventory_counts"
  | "timecards"
  | "timeclock";

export function asRecord(v: unknown): BoJson | null {
  if (v && typeof v === "object" && !Array.isArray(v)) {
    return v as BoJson;
  }
  return null;
}

export function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export function asString(v: unknown): string | null {
  if (typeof v === "string" && v.length > 0) return v;
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return null;
}

export function asNumber(v: unknown): number | null {
  if (typeof v === "number" && Number.isFinite(v)) return v;
  if (typeof v === "string" && v.trim()) {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function pickExternalId(row: BoJson, ...keys: string[]): string | null {
  for (const k of keys) {
    const v = asString(row[k]);
    if (v) return v;
  }
  return null;
}

/** Best-effort extract of a list array from undocumented BO responses. */
export function extractListRows(payload: unknown): BoJson[] {
  const root = asRecord(payload);
  if (!root) return [];
  const candidates = [
    root.orders,
    root.list,
    root.items,
    root.rows,
    root.data,
    root.timecards,
    root.timeCards,
    root.report,
    root.results,
    root.adjustments,
    root.counts,
  ];
  for (const c of candidates) {
    if (Array.isArray(c)) {
      return c
        .map((x) => asRecord(x))
        .filter((x): x is BoJson => Boolean(x));
    }
    const nested = asRecord(c);
    if (nested) {
      for (const k of ["orders", "list", "items", "rows", "timecards"]) {
        const arr = nested[k];
        if (Array.isArray(arr)) {
          return arr
            .map((x) => asRecord(x))
            .filter((x): x is BoJson => Boolean(x));
        }
      }
    }
  }
  // Some endpoints return { result:"ok", <arrayField>: [...] } with unknown key.
  for (const [k, v] of Object.entries(root)) {
    if (k === "result" || k === "message" || k === "error") continue;
    if (Array.isArray(v) && v.length && asRecord(v[0])) {
      return v
        .map((x) => asRecord(x))
        .filter((x): x is BoJson => Boolean(x));
    }
  }
  return [];
}

export function isBoOk(payload: unknown): boolean {
  const root = asRecord(payload);
  if (!root) return false;
  const result = asString(root.result)?.toLowerCase();
  if (result === "ok") return true;
  if (root.status === true) return true;
  return false;
}

/** ownercab reports many failures as HTTP 200 with result "error". */
export function boFailure(payload: unknown): string | null {
  const root = asRecord(payload);
  if (!root) return Array.isArray(payload) ? null : "respuesta vacía";
  const result = asString(root.result)?.toLowerCase();
  if (result && result !== "ok") {
    return asString(root.message) ?? asString(root.error) ?? `result=${result}`;
  }
  return null;
}
