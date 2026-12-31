/** Pure decisions for sync windows and for protecting stored history. */
import { SYNC_HISTORY_START } from "./sync-summary";

type Json = Record<string, unknown>;

const MINUTE = 60_000;
export const DAY = 24 * 60 * MINUTE;
export const RESUME_OVERLAP_MS = 5 * MINUTE;
/** Timecards are often corrected days later. */
export const TIMECARD_LOOKBACK_MS = 35 * DAY;

const COVERAGE_PREFIX = "covered_from:";

export function encodeCoverage(from: Date): string {
  return `${COVERAGE_PREFIX}${from.toISOString()}`;
}

/** Start of the range known to be fully downloaded; null when unknown. */
export function decodeCoverage(cursor: string | null | undefined): Date | null {
  if (!cursor?.startsWith(COVERAGE_PREFIX)) return null;
  return parseDate(cursor.slice(COVERAGE_PREFIX.length));
}

export function parseDate(v: unknown): Date | null {
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function asJson(v: unknown): Json | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : null;
}

/** Key-order independent JSON, so jsonb round trips compare equal. */
export function stableJson(v: unknown): string {
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map((x) => stableJson(x ?? null)).join(",")}]`;
  const o = asJson(v);
  if (o) {
    return `{${Object.keys(o)
      .filter((k) => o[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v ?? null);
}

export function sameJson(a: unknown, b: unknown): boolean {
  return stableJson(a) === stableJson(b);
}

export type WindowPlan = {
  from: Date;
  resumed: boolean;
  /** Coverage to store once this pull completes without truncation. */
  coverageAfter: Date;
  /** True when stored data exists but older history was never completed. */
  fillingGap: boolean;
};

/**
 * Decide where a pull starts. Resuming requires proof (coverage) that the
 * whole range was downloaded before. The newest stored row proves nothing:
 * Loyverse lists newest first, so an interrupted or short first load leaves
 * recent rows and a hole behind them.
 */
export function planWindow(input: {
  since?: string | null;
  full?: boolean;
  watermarkAt: Date | null;
  coveredFrom: Date | null;
  hasRows: boolean;
  overlapMs?: number;
  /** Re-read the whole covered range even when resuming. */
  rereadAll?: boolean;
  /** Earliest still-open record that must be re-read. */
  reopenFrom?: Date | null;
  now?: Date;
}): WindowPlan {
  const now = input.now ?? new Date();
  const base = new Date(SYNC_HISTORY_START);
  const requested = input.since ? parseDate(input.since) : null;
  if (input.since && !requested) {
    throw new Error(`Fecha de inicio inválida: ${input.since}`);
  }
  const covered = input.hasRows ? input.coveredFrom : null;
  const required = requested ?? base;
  const coverageAfter = covered && covered < required ? covered : required;

  if (input.full) {
    return { from: required, resumed: false, coverageAfter, fillingGap: false };
  }

  if (!covered || !input.watermarkAt || covered > required) {
    return {
      from: required,
      resumed: false,
      coverageAfter,
      fillingGap: input.hasRows || Boolean(input.watermarkAt),
    };
  }

  const anchor = Math.min(input.watermarkAt.getTime(), now.getTime());
  let from = anchor - (input.overlapMs ?? RESUME_OVERLAP_MS);
  if (input.reopenFrom) {
    from = Math.min(from, input.reopenFrom.getTime() - RESUME_OVERLAP_MS);
  }
  from = input.rereadAll ? covered.getTime() : Math.max(from, covered.getTime());
  return { from: new Date(from), resumed: true, coverageAfter: covered, fillingGap: false };
}

/** Next watermark: never backwards, never in the future. */
export function nextWatermark(
  previous: Date | null,
  seen: Date | null,
  now: Date = new Date(),
): Date {
  const clamp = (d: Date) => Math.min(d.getTime(), now.getTime());
  const candidates = [previous, seen].filter((d): d is Date => Boolean(d)).map(clamp);
  return candidates.length ? new Date(Math.max(...candidates)) : now;
}

function isBlank(v: unknown): boolean {
  return v === null || v === undefined || v === "" || (Array.isArray(v) && v.length === 0);
}

const PROTECTED_RECEIPT = [
  "receipt_date",
  "created_at",
  "receipt_type",
  "total_money",
  "store_id",
  "line_items",
  "payments",
];
const PROTECTED_SHIFT = [
  "opened_at",
  "closed_at",
  "store_id",
  "pos_device_id",
  "opened_by_employee",
  "gross_sales",
  "net_sales",
];

export type HistoryDecision =
  | { action: "create"; raw: Json }
  | { action: "update"; raw: Json }
  | { action: "skip"; reason: "unchanged" | "stale" };

/**
 * Decide how an incoming shift/receipt applies to the stored one.
 * Older versions are ignored, and fields that place a record in reports
 * (date, total, lines) keep their stored value if the payload lacks them.
 */
export function decideHistoryWrite(
  kind: "shift" | "receipt",
  stored: unknown,
  incoming: Json,
  exists: boolean,
): HistoryDecision {
  if (!exists) return { action: "create", raw: incoming };
  const prev = asJson(stored);
  if (!prev) return { action: "update", raw: incoming };

  const prevAt = parseDate(prev.updated_at);
  const nextAt = parseDate(incoming.updated_at);
  if (prevAt && nextAt && nextAt < prevAt) return { action: "skip", reason: "stale" };

  const merged: Json = { ...prev, ...incoming };
  for (const key of kind === "receipt" ? PROTECTED_RECEIPT : PROTECTED_SHIFT) {
    if (isBlank(incoming[key]) && !isBlank(prev[key])) merged[key] = prev[key];
  }
  if (sameJson(prev, merged)) return { action: "skip", reason: "unchanged" };
  return { action: "update", raw: merged };
}

const NUMERIC = /^-?\d+(\.\d+)?$/;

/**
 * Whether writing `payload` would leave the stored mirror row as it is.
 * Compares mapped columns too, because local edits do not touch `raw`.
 */
export function mirrorUnchanged(
  existing: Record<string, unknown>,
  payload: Record<string, unknown>,
  ignore: string[] = [],
): boolean {
  for (const [key, next] of Object.entries(payload)) {
    if (next === undefined || key === "updatedAt" || ignore.includes(key)) continue;
    const prev = existing[key];
    if (sameJson(prev, next)) continue;
    if (
      typeof prev === "string" &&
      typeof next === "string" &&
      NUMERIC.test(prev) &&
      NUMERIC.test(next) &&
      Number(prev) === Number(next)
    ) {
      continue;
    }
    return false;
  }
  return true;
}
