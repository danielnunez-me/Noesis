/**
 * Loyverse Back Office (ownercab) stores money and inventory quantities
 * in milli-units (×1000). Convert to monetary / display units before
 * persisting projected columns or rendering Datos tables.
 */
import { asNumber } from "./types";

export const BO_UNIT_SCALE = 1000;

/** Convert ownercab milli-amount → monetary unit (e.g. 197700 → 197.7). */
export function boMoney(v: unknown): number | null {
  const n = asNumber(v);
  if (n == null) return null;
  return n / BO_UNIT_SCALE;
}

/** Convert ownercab milli-qty → unit quantity (e.g. 32000 → 32). */
export function boQty(v: unknown): number | null {
  return boMoney(v);
}

export function boMoneyStr(v: unknown): string | null {
  const n = boMoney(v);
  return n == null ? null : String(n);
}

export function boQtyStr(v: unknown): string | null {
  const n = boQty(v);
  return n == null ? null : String(n);
}

/** Prefer first non-null, non-zero raw milli value; else first non-null. */
export function preferBoRaw(...vals: unknown[]): number | null {
  let first: number | null = null;
  for (const v of vals) {
    const n = asNumber(v);
    if (n == null) continue;
    if (first == null) first = n;
    if (n !== 0) return n;
  }
  return first;
}

export function sumBoRaw(
  rows: Array<Record<string, unknown>>,
  key: string,
): number {
  let sum = 0;
  for (const row of rows) {
    const n = asNumber(row[key]);
    if (n != null) sum += n;
  }
  return sum;
}

/** Normalize a PO line for storage/display (qty + money in real units). */
export function normalizePoLine(
  line: Record<string, unknown>,
): Record<string, unknown> {
  // Already converted (has raw milli mirrors) — leave as-is.
  if (line.quantityRaw != null || line.amountRaw != null || line.supplyCostRaw != null) {
    return line;
  }
  return {
    ...line,
    quantity: boQty(line.quantity) ?? line.quantity ?? null,
    received: boQty(line.received) ?? line.received ?? null,
    incomingInOrder:
      boQty(line.incomingInOrder) ?? line.incomingInOrder ?? null,
    incoming: boQty(line.incoming) ?? line.incoming ?? null,
    inStock: boQty(line.inStock) ?? line.inStock ?? null,
    supplyCost: boMoney(line.supplyCost) ?? line.supplyCost ?? null,
    amount: boMoney(line.amount) ?? line.amount ?? null,
    // Keep raw milli mirrors for debugging / idempotent re-normalize.
    quantityRaw: asNumber(line.quantity),
    supplyCostRaw: asNumber(line.supplyCost),
    amountRaw: asNumber(line.amount),
  };
}

export function normalizeLandedCost(
  row: Record<string, unknown>,
): Record<string, unknown> {
  if (row.amountRaw != null) return row;
  return {
    ...row,
    amount: boMoney(row.amount) ?? row.amount ?? null,
    amountRaw: asNumber(row.amount),
  };
}
