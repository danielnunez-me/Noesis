/**
 * Loyverse Back Office (ownercab) money is integer **cents** (×100).
 * Inventory quantities use milli-units (×1000).
 * Convert before persisting projected columns or rendering Datos.
 */
import { asNumber } from "./types";

/** Money: cents → monetary unit (15625 → 156.25, 500000 → 5000). */
export const BO_MONEY_SCALE = 100;

/** Qty: milli-units → unit quantity (32000 → 32). */
export const BO_QTY_SCALE = 1000;

/** @deprecated use BO_MONEY_SCALE — kept for call-site clarity */
export const BO_UNIT_SCALE = BO_MONEY_SCALE;

/** Convert ownercab integer cents → monetary unit. */
export function boMoney(v: unknown): number | null {
  const n = asNumber(v);
  if (n == null) return null;
  return n / BO_MONEY_SCALE;
}

/** Convert ownercab milli-qty → unit quantity. */
export function boQty(v: unknown): number | null {
  const n = asNumber(v);
  if (n == null) return null;
  return n / BO_QTY_SCALE;
}

export function boMoneyStr(v: unknown): string | null {
  const n = boMoney(v);
  return n == null ? null : String(n);
}

export function boQtyStr(v: unknown): string | null {
  const n = boQty(v);
  return n == null ? null : String(n);
}

/** Prefer first non-null, non-zero raw integer; else first non-null. */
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

/**
 * Normalize a PO line for storage/display.
 * Prefers *Raw integer sources so a scale fix re-derives correctly.
 */
export function normalizePoLine(
  line: Record<string, unknown>,
): Record<string, unknown> {
  const quantityRaw = asNumber(line.quantityRaw) ?? asNumber(line.quantity);
  const supplyCostRaw =
    asNumber(line.supplyCostRaw) ?? asNumber(line.supplyCost);
  const amountRaw = asNumber(line.amountRaw) ?? asNumber(line.amount);
  const receivedRaw = asNumber(line.receivedRaw) ?? asNumber(line.received);
  const incomingInOrderRaw =
    asNumber(line.incomingInOrderRaw) ?? asNumber(line.incomingInOrder);
  const incomingRaw = asNumber(line.incomingRaw) ?? asNumber(line.incoming);
  const inStockRaw = asNumber(line.inStockRaw) ?? asNumber(line.inStock);

  return {
    ...line,
    quantity: quantityRaw == null ? null : quantityRaw / BO_QTY_SCALE,
    received: receivedRaw == null ? null : receivedRaw / BO_QTY_SCALE,
    incomingInOrder:
      incomingInOrderRaw == null ? null : incomingInOrderRaw / BO_QTY_SCALE,
    incoming: incomingRaw == null ? null : incomingRaw / BO_QTY_SCALE,
    inStock: inStockRaw == null ? null : inStockRaw / BO_QTY_SCALE,
    supplyCost: supplyCostRaw == null ? null : supplyCostRaw / BO_MONEY_SCALE,
    amount: amountRaw == null ? null : amountRaw / BO_MONEY_SCALE,
    quantityRaw,
    receivedRaw,
    incomingInOrderRaw,
    incomingRaw,
    inStockRaw,
    supplyCostRaw,
    amountRaw,
  };
}

export function normalizeLandedCost(
  row: Record<string, unknown>,
): Record<string, unknown> {
  const amountRaw = asNumber(row.amountRaw) ?? asNumber(row.amount);
  return {
    ...row,
    amount: amountRaw == null ? null : amountRaw / BO_MONEY_SCALE,
    amountRaw,
  };
}
