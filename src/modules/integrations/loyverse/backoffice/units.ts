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

/** Stock adjustment line: quantity milli, cost cents → units + money + line total. */
export function normalizeAdjLine(
  line: Record<string, unknown>,
): Record<string, unknown> {
  const quantityRaw = asNumber(line.quantityRaw) ?? asNumber(line.quantity);
  const costRaw = asNumber(line.costRaw) ?? asNumber(line.cost);
  const quantity =
    quantityRaw == null ? null : quantityRaw / BO_QTY_SCALE;
  const cost = costRaw == null ? null : costRaw / BO_MONEY_SCALE;
  const amount =
    quantity != null && cost != null ? quantity * cost : null;
  return {
    ...line,
    quantity,
    cost,
    supplyCost: cost,
    amount,
    quantityRaw,
    costRaw,
    amountRaw:
      amount != null ? Math.round(amount * BO_MONEY_SCALE) : null,
  };
}

/**
 * Inventory count line: expected/count/difference milli-qty;
 * costDifference (and cost if present) integer cents.
 */
export function normalizeCountLine(
  line: Record<string, unknown>,
): Record<string, unknown> {
  const expectedRaw = asNumber(line.expectedRaw) ?? asNumber(line.expected);
  const countRaw = asNumber(line.countRaw) ?? asNumber(line.count);
  const differenceRaw =
    asNumber(line.differenceRaw) ?? asNumber(line.difference);
  const costDifferenceRaw =
    asNumber(line.costDifferenceRaw) ?? asNumber(line.costDifference);
  const costRaw = asNumber(line.costRaw) ?? asNumber(line.cost);

  const expected =
    expectedRaw == null ? null : expectedRaw / BO_QTY_SCALE;
  const count = countRaw == null ? null : countRaw / BO_QTY_SCALE;
  const difference =
    differenceRaw == null ? null : differenceRaw / BO_QTY_SCALE;
  const costDifference =
    costDifferenceRaw == null
      ? null
      : costDifferenceRaw / BO_MONEY_SCALE;
  const cost = costRaw == null ? null : costRaw / BO_MONEY_SCALE;
  const amount = costDifference;

  return {
    ...line,
    expected,
    count,
    difference,
    costDifference,
    cost,
    supplyCost: cost,
    quantity: count ?? expected,
    amount,
    expectedRaw,
    countRaw,
    differenceRaw,
    costDifferenceRaw,
    costRaw,
    amountRaw: costDifferenceRaw,
  };
}

/**
 * Count lines where expected qty and counted qty are both set and differ.
 * Used for Recuentos de Inventario descuadre badges.
 */
export function countDescuadreLines(
  lines: Array<Record<string, unknown>>,
): number {
  let n = 0;
  for (const line of lines) {
    const expected = asNumber(line.expected);
    const count = asNumber(line.count);
    if (expected == null || count == null) continue;
    if (expected !== count) n += 1;
  }
  return n;
}

/** Sum converted line `amount` values (monetary units). */
export function sumNormalizedLineAmounts(
  lines: Array<Record<string, unknown>>,
): number | null {
  let sum = 0;
  let any = false;
  for (const line of lines) {
    const n = asNumber(line.amount);
    if (n == null) continue;
    sum += n;
    any = true;
  }
  return any ? sum : null;
}

export function moneyLooksLikeCentsScale(
  amount: unknown,
  amountRaw: unknown,
): boolean {
  const raw = asNumber(amountRaw);
  const amt = asNumber(amount);
  if (raw == null || amt == null || raw === 0) return true;
  return Math.abs(amt - raw / BO_MONEY_SCALE) <= 0.01;
}
