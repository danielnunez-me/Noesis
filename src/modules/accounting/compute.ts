/**
 * Pure accounting engine for Generar Contabilidad. No I/O, no AI.
 * Inputs are monetary units; arithmetic runs in integer cents.
 */
import { EXPENSE_CATEGORIES as CATEGORY_OPTIONS } from "@/modules/datos/expense-categories";
import { staffCategoryLabel } from "@/modules/datos/payroll-plan";
import { rangeDays, type AccountingConfig, type CostBasis } from "./config";
import { formatDay, formatMoney, formatPercent } from "./format";

type Money = string | number | null | undefined;
type Json = Record<string, unknown>;

export type ReceiptInput = {
  day: string;
  type: string | null;
  cancelled: boolean;
  total: Money;
  tax: Money;
  discount: Money;
  tip: Money;
  surcharge: Money;
  payments: Json[];
  lines: Json[];
};

export type PurchaseInput = {
  day: string;
  number: string;
  supplier: string;
  status: string | null;
  total: Money;
  items: Money;
  landed: Money;
  receivedQty: Money;
  orderedQty: Money;
  lines: Json[];
  landedCosts: Json[];
  /** Locally edited orders keep the user's total in `total`. */
  localEdit: boolean;
};

export type ExpenseInput = {
  day: string;
  category: string;
  concept: string;
  amount: Money;
  status: string;
  deleted: boolean;
  /** "orden_compra" when imported from a purchase order. */
  sourceKind?: string | null;
};

export type PayrollInput = {
  day: string;
  employeeId: string;
  employeeName: string;
  base: Money;
  overtime: Money;
  commissions: Money;
  bonuses: Money;
  deductions: Money;
  net: Money;
  status: string;
  sourceKind: string | null;
  concept: string | null;
  staffCategory: string | null;
  /** The schedule that generated this payment was later soft-deleted. */
  sourceDeleted: boolean;
  deleted: boolean;
};

export type PartnerInput = {
  name: string;
  percent: Money;
  status: string;
  joinedDay: string | null;
  deleted: boolean;
};

export type PendingInput = { count: number; amount: number };

export type AccountingInput = {
  receipts: ReceiptInput[];
  purchases: PurchaseInput[];
  expenses: ExpenseInput[];
  payroll: PayrollInput[];
  partners: PartnerInput[];
  /** Pending one-off staff expenses that have no payment row yet. */
  pendingStaff: PendingInput;
  /** Recurring expense occurrences not yet marked as paid. */
  projectedExpenses: PendingInput;
  /** Day of the oldest receipt stored for the tenant. */
  firstReceiptDay?: string | null;
};

export type Bucket = { key: string; label: string; count: number; amount: number };

export type AccountingResult = {
  costBasis: CostBasis | null;
  totals: {
    grossSales: number;
    discounts: number;
    refunds: number;
    netSales: number;
    taxes: number;
    tips: number;
    cost: number;
    grossProfit: number;
    expenses: number;
    payroll: number;
    staffExpenses: number;
    operatingExpenses: number;
    netProfit: number;
    grossMargin: number | null;
    netMargin: number | null;
  };
  sales: {
    receipts: number;
    refunds: number;
    collected: number;
    cogs: number;
    byPayment: Bucket[];
    granularity: "day" | "month";
    byPeriod: (Bucket & { cogs: number })[];
    topCostItems: Bucket[];
  } | null;
  purchases: {
    count: number;
    items: number;
    landed: number;
    total: number;
    bySupplier: (Bucket & { items: number; landed: number })[];
    orders: { day: string; number: string; supplier: string; amount: number }[];
  } | null;
  expenses: {
    count: number;
    byCategory: Bucket[];
    rows: { day: string; concept: string; category: string; amount: number }[];
  } | null;
  payroll: {
    count: number;
    byEmployee: (Bucket & { base: number; extras: number; deductions: number })[];
    rows: { day: string; employee: string; concept: string; amount: number }[];
  } | null;
  staffExpenses: {
    count: number;
    byCategory: Bucket[];
    byConcept: (Bucket & { employee: string })[];
  } | null;
  partners: {
    distributable: number;
    distributed: number;
    unassigned: number;
    unassignedPercent: number;
    shares: { name: string; percent: number; amount: number }[];
    note: string | null;
  } | null;
  warnings: string[];
  notes: string[];
};

function num(v: unknown): number {
  if (v == null || v === "") return 0;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : 0;
}

function roundHalfAway(n: number): number {
  return Math.sign(n) * Math.round(Math.abs(n) + 1e-7);
}

/** Monetary units → integer cents. */
export function toCents(v: unknown): number {
  return roundHalfAway(num(v) * 100) || 0;
}

const money = (cents: number) => (cents === 0 ? 0 : cents / 100);
const lower = (v: unknown) => String(v ?? "").trim().toLowerCase();
const upper = (v: unknown) => String(v ?? "").trim().toUpperCase();
const text = (v: unknown) => (v == null ? "" : String(v).trim());

const EXPENSE_CATEGORIES: Record<string, string> = Object.fromEntries(
  CATEGORY_OPTIONS.map((c) => [c.value, c.label]),
);

function expenseCategoryLabel(key: string): string {
  return (
    EXPENSE_CATEGORIES[key] ??
    (key ? key.charAt(0).toUpperCase() + key.slice(1) : "General")
  );
}

type Acc = { key: string; label: string; count: number; cents: number; extra: Record<string, number> };

class Grouper {
  private map = new Map<string, Acc>();
  add(key: string, label: string, cents: number, extra: Record<string, number> = {}, count = 1) {
    let acc = this.map.get(key);
    if (!acc) {
      acc = { key, label, count: 0, cents: 0, extra: {} };
      this.map.set(key, acc);
    }
    acc.count += count;
    acc.cents += cents;
    for (const [k, v] of Object.entries(extra)) acc.extra[k] = (acc.extra[k] ?? 0) + v;
  }
  sorted(by: "amount" | "key" = "amount"): Acc[] {
    const list = [...this.map.values()];
    return by === "key"
      ? list.sort((a, b) => a.key.localeCompare(b.key))
      : list.sort((a, b) => b.cents - a.cents || a.label.localeCompare(b.label, "es"));
  }
  get(key: string): number {
    return this.map.get(key)?.cents ?? 0;
  }
}

const bucket = (a: Acc): Bucket => ({
  key: a.key,
  label: a.label,
  count: a.count,
  amount: money(a.cents),
});

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

// ---------------------------------------------------------------- sales

function lineCost(line: Json): number {
  if (line.cost_total != null) return num(line.cost_total);
  return num(line.cost) * num(line.quantity);
}

function computeSales(receipts: ReceiptInput[], config: AccountingConfig) {
  const granularity = rangeDays(config.from, config.to) > 45 ? "month" : "day";
  const byPayment = new Grouper();
  const byPeriod = new Grouper();
  const byItem = new Grouper();
  let gross = 0, discounts = 0, refunds = 0, taxes = 0, tips = 0, collected = 0, cogs = 0;
  let saleCount = 0, refundCount = 0, missingCost = 0, noLines = 0;

  for (const r of receipts) {
    if (r.cancelled || r.day < config.from || r.day > config.to) continue;
    const type = upper(r.type) || "SALE";
    if (type !== "SALE" && type !== "REFUND") continue;
    const isRefund = type === "REFUND";
    const sign = isRefund ? -1 : 1;
    const abs = (v: unknown) => Math.abs(toCents(v));

    const total = abs(r.total);
    const tax = abs(r.tax);
    const tip = abs(r.tip);
    const discount = abs(r.discount);

    // Tips belong to staff. Remove them only when the receipt total holds them.
    let tipInTotal = 0;
    if (tip > 0) {
      const lineSum = r.lines.reduce((s, l) => s + abs(l.total_money), 0);
      const expected = lineSum + abs(r.surcharge);
      if (!r.lines.length || total - expected >= tip - 1) tipInTotal = tip;
    }
    const net = total - tax - tipInTotal;

    let cost = 0;
    if (!r.lines.length) noLines += 1;
    for (const l of r.lines) {
      const c = Math.abs(toCents(lineCost(l)));
      if (c === 0 && abs(l.total_money) > 0) missingCost += 1;
      cost += c;
      const name = text(l.item_name) || text(l.name) || "Sin nombre";
      byItem.add(text(l.item_id) || name, name, sign * c);
    }

    if (isRefund) {
      refundCount += 1;
      refunds += net;
    } else {
      saleCount += 1;
      gross += net + discount;
      discounts += discount;
    }
    taxes += sign * tax;
    tips += sign * tip;
    collected += sign * total;
    cogs += sign * cost;

    const period = granularity === "day" ? r.day : r.day.slice(0, 7);
    byPeriod.add(period, period, sign * net, { cogs: sign * cost }, isRefund ? 0 : 1);

    let paid = 0;
    for (const p of r.payments) {
      const amount = abs(p.money_amount);
      const name = text(p.name) || text(p.type) || "Sin especificar";
      byPayment.add(name.toLowerCase(), name, sign * amount, {}, isRefund ? 0 : 1);
      paid += amount;
    }
    if (paid !== total) {
      byPayment.add("__none", "Sin especificar", sign * (total - paid), {}, isRefund ? 0 : 1);
    }
  }

  return {
    gross, discounts, refunds, taxes, tips, collected, cogs,
    net: gross - discounts - refunds,
    saleCount, refundCount, missingCost, noLines,
    granularity: granularity as "day" | "month",
    byPayment, byPeriod, byItem,
  };
}

// ------------------------------------------------------------ purchases

const CANCELLED = new Set(["CANCELED", "CANCELLED", "CANCEL", "ANULADA", "ANULADO", "DELETED"]);
const RECEIVED = new Set(["CLOSED", "RECEIVED", "RECIEVED", "COMPLETED", "RECIBIDA", "CERRADA"]);

/** Amount of one received purchase order, or null when nothing was received. */
export function purchaseAmounts(p: PurchaseInput): { items: number; landed: number } | null {
  const status = upper(p.status);
  if (CANCELLED.has(status)) return null;
  const ordered = num(p.orderedQty);
  const received = num(p.receivedQty);
  const partial = /PARTIAL|PARCIAL/.test(status) || (!RECEIVED.has(status) && received > 0 && !status.includes("DRAFT"));
  if (!RECEIVED.has(status) && !partial) return null;

  const total = toCents(p.total);
  let items = toCents(p.items);
  let landed = toCents(p.landed);

  const live = (l: Json) => !CANCELLED.has(upper(l.status));
  const sum = (rows: Json[]) => rows.reduce((s, l) => s + toCents(l.amount), 0);
  const cancelledItems = sum(p.lines.filter((l) => !live(l)));
  const cancelledLanded = sum(p.landedCosts.filter((l) => !live(l)));

  const edited = p.localEdit && total !== items && total !== items + landed;
  if ((items === 0 && landed === 0) || edited) {
    // Only a header total is available.
    items = edited ? total : Math.max(0, total - cancelledItems - cancelledLanded);
    landed = 0;
  } else {
    // Header totals may still carry cancelled lines; drop them once.
    const strip = (header: number, rows: Json[], cancelled: number) => {
      if (!cancelled) return header;
      const all = sum(rows);
      return Math.abs(header - all) <= 1 ? Math.max(0, header - cancelled) : header;
    };
    items = strip(items, p.lines, cancelledItems);
    landed = strip(landed, p.landedCosts, cancelledLanded);
  }

  if (partial) {
    const liveLines = p.lines.filter(live);
    if (!edited && liveLines.length && liveLines.some((l) => l.received != null)) {
      items = liveLines.reduce((s, l) => {
        const q = num(l.quantity);
        const r = num(l.received);
        if (q <= 0) return s;
        return s + roundHalfAway((toCents(l.amount) * Math.min(r, q)) / q);
      }, 0);
    } else {
      items = ordered > 0 ? roundHalfAway((items * Math.min(received, ordered)) / ordered) : 0;
    }
    if (p.landedCosts.length && !edited) {
      landed = sum(p.landedCosts.filter((l) => RECEIVED.has(upper(l.status))));
    } else if (ordered > 0) {
      landed = roundHalfAway((landed * Math.min(received, ordered)) / ordered);
    }
  }
  return { items, landed };
}

function computePurchases(rows: PurchaseInput[], config: AccountingConfig) {
  const bySupplier = new Grouper();
  const orders: { day: string; number: string; supplier: string; amount: number }[] = [];
  let items = 0, landed = 0, count = 0, open = 0;
  for (const p of rows) {
    if (p.day < config.from || p.day > config.to) continue;
    const a = purchaseAmounts(p);
    if (!a) {
      if (!CANCELLED.has(upper(p.status))) open += 1;
      continue;
    }
    const amount = a.items + a.landed;
    if (amount === 0) continue;
    const supplier = p.supplier || "Sin proveedor";
    items += a.items;
    landed += a.landed;
    count += 1;
    bySupplier.add(supplier.toLowerCase(), supplier, amount, a);
    orders.push({ day: p.day, number: p.number, supplier, amount: money(amount) });
  }
  orders.sort((a, b) => a.day.localeCompare(b.day) || a.number.localeCompare(b.number));
  return { items, landed, total: items + landed, count, open, bySupplier, orders };
}

// ------------------------------------------------------------- partners

/** Split cents by percent with largest-remainder rounding. */
export function splitProfit(cents: number, percents: number[]): number[] {
  const exact = percents.map((p) => (cents * Math.round(p * 10000)) / 1_000_000);
  const target = roundHalfAway(exact.reduce((s, v) => s + v, 0));
  const out = exact.map((v) => Math.floor(v + 1e-9));
  let left = target - out.reduce((s, v) => s + v, 0);
  const order = exact
    .map((v, i) => ({ i, rem: v - out[i] }))
    .sort((a, b) => b.rem - a.rem || a.i - b.i);
  for (let k = 0; left > 0 && order.length; k = (k + 1) % order.length) {
    out[order[k].i] += 1;
    left -= 1;
  }
  return out;
}

// --------------------------------------------------------------- engine

export function resolveCostBasis(config: AccountingConfig): CostBasis | null {
  const { sales, purchases } = config.include;
  if (sales && purchases) return config.costBasis;
  if (purchases) return "purchases";
  if (sales) return "cogs";
  return null;
}

export function computeAccounting(input: AccountingInput, config: AccountingConfig): AccountingResult {
  const inc = config.include;
  const inRange = (d: string) => d >= config.from && d <= config.to;
  const warnings: string[] = [];
  const notes: string[] = [];
  const costBasis = resolveCostBasis(config);

  const sales = inc.sales ? computeSales(input.receipts, config) : null;
  const purchases = inc.purchases ? computePurchases(input.purchases, config) : null;

  const netSales = sales?.net ?? 0;
  const cost = costBasis === "purchases" ? purchases!.total : costBasis === "cogs" ? sales!.cogs : 0;
  const grossProfit = netSales - cost;

  const first = input.firstReceiptDay;
  if (sales && first && first <= config.to && rangeDays(config.from, first) > 7) {
    warnings.push(`Los recibos guardados empiezan el ${formatDay(first)}. El período incluye costos y gastos anteriores a esa fecha sin sus ventas.`);
  }
  if (sales && purchases) {
    notes.push(
      costBasis === "purchases"
        ? `El costo se calcula con las compras recibidas en el período. El costo de lo vendido según los recibos (${formatMoney(money(sales.cogs))}) es solo informativo para no contarlo dos veces.`
        : `El costo se calcula con el costo de lo vendido según los recibos. Las compras del período (${formatMoney(money(purchases.total))}) son solo informativas para no contarlas dos veces.`,
    );
  }
  if (costBasis === "cogs" && sales) {
    if (sales.missingCost) {
      warnings.push(`${plural(sales.missingCost, "línea vendida no tiene", "líneas vendidas no tienen")} costo registrado; la utilidad bruta puede estar sobrestimada.`);
    }
    if (sales.noLines) {
      warnings.push(`${plural(sales.noLines, "recibo no tiene", "recibos no tienen")} detalle de artículos; su costo no está incluido.`);
    }
  }
  if (costBasis === "purchases" && purchases && sales && sales.saleCount > 0 && purchases.count === 0) {
    warnings.push("No hay compras recibidas en el período, así que el costo es cero. Puedes usar el costo de lo vendido según los recibos.");
  }
  if (purchases?.open) {
    notes.push(`${plural(purchases.open, "orden de compra abierta no se incluye", "órdenes de compra abiertas no se incluyen")} porque aún no se ha recibido.`);
  }

  // Expenses
  let expensesTotal = 0;
  let expenses: AccountingResult["expenses"] = null;
  const byCategory = new Grouper();
  let fromPurchases = 0;
  if (inc.expenses) {
    const rows: NonNullable<AccountingResult["expenses"]>["rows"] = [];
    let pending = 0, pendingCount = 0;
    for (const e of input.expenses) {
      if (e.deleted || !inRange(e.day)) continue;
      const status = lower(e.status);
      const cents = toCents(e.amount);
      if (status === "pendiente") {
        pending += cents;
        pendingCount += 1;
        continue;
      }
      if (status !== "pagado") continue;
      const key = lower(e.category) || "general";
      const label = expenseCategoryLabel(key);
      expensesTotal += cents;
      if (e.sourceKind === "orden_compra") fromPurchases += cents;
      byCategory.add(key, label, cents);
      rows.push({ day: e.day, concept: e.concept, category: label, amount: money(cents) });
    }
    rows.sort((a, b) => a.day.localeCompare(b.day) || a.concept.localeCompare(b.concept, "es"));
    expenses = { count: rows.length, byCategory: byCategory.sorted().map(bucket), rows };
    if (pendingCount) {
      notes.push(`Gastos pendientes de pago no incluidos: ${pendingCount} por ${formatMoney(money(pending))}.`);
    }
    if (input.projectedExpenses.count) {
      notes.push(`Gastos recurrentes programados sin marcar como pagados, no incluidos: ${input.projectedExpenses.count} por ${formatMoney(input.projectedExpenses.amount)}.`);
    }
  }

  // Payroll and staff expenses share payroll_runs; each row goes to one side.
  let payrollTotal = 0, staffTotal = 0;
  const byEmployee = new Grouper();
  const byStaffCategory = new Grouper();
  const byStaffConcept = new Grouper();
  const staffEmployee = new Map<string, string>();
  const payrollRows: NonNullable<AccountingResult["payroll"]>["rows"] = [];
  let staffCount = 0, deductionsTotal = 0;
  let pendingPay = 0, pendingPayCount = 0;
  let pendingStaff = toCents(input.pendingStaff.amount), pendingStaffCount = input.pendingStaff.count;
  let orphan = 0, orphanCount = 0;

  for (const r of input.payroll) {
    if (r.deleted || !inRange(r.day)) continue;
    const isStaff = r.sourceKind === "gastos_personal";
    if (isStaff ? !inc.staffExpenses : !inc.payroll) continue;
    const status = lower(r.status);
    const cents = toCents(r.net);
    if (status === "pendiente") {
      if (isStaff) {
        pendingStaff += cents;
        pendingStaffCount += 1;
      } else {
        pendingPay += cents;
        pendingPayCount += 1;
      }
      continue;
    }
    if (status !== "pagado") continue;
    if (r.sourceDeleted) {
      orphan += cents;
      orphanCount += 1;
    }
    if (isStaff) {
      staffTotal += cents;
      staffCount += 1;
      const cat = r.staffCategory || "otros";
      byStaffCategory.add(cat, staffCategoryLabel(cat), cents);
      const concept = r.concept || "Gasto de personal";
      const key = `${concept.toLowerCase()}|${r.employeeId}`;
      staffEmployee.set(key, r.employeeName);
      byStaffConcept.add(key, concept, cents);
    } else {
      payrollTotal += cents;
      const deductions = toCents(r.deductions);
      deductionsTotal += deductions;
      byEmployee.add(r.employeeId, r.employeeName, cents, {
        base: toCents(r.base),
        extras: toCents(r.overtime) + toCents(r.commissions) + toCents(r.bonuses),
        deductions,
      });
      payrollRows.push({
        day: r.day,
        employee: r.employeeName,
        concept: r.concept || (r.sourceKind === "nomina_fija" ? "Nómina fija" : "Pago manual"),
        amount: money(cents),
      });
    }
  }
  payrollRows.sort((a, b) => a.day.localeCompare(b.day) || a.employee.localeCompare(b.employee, "es"));

  if (inc.payroll && pendingPayCount) {
    notes.push(`Pagos de nómina pendientes no incluidos: ${pendingPayCount} por ${formatMoney(money(pendingPay))}.`);
  }
  if (inc.staffExpenses && pendingStaffCount) {
    notes.push(`Gastos de personal pendientes no incluidos: ${pendingStaffCount} por ${formatMoney(money(pendingStaff))}.`);
  }
  if (deductionsTotal) {
    notes.push(`La nómina se cuenta por el neto pagado, después de ${formatMoney(money(deductionsTotal))} en deducciones.`);
  }
  if (orphanCount) {
    warnings.push(`Se ${orphanCount === 1 ? "incluye 1 pago registrado" : `incluyen ${orphanCount} pagos registrados`} por ${formatMoney(money(orphan))} cuya nómina fija o gasto de personal de origen fue eliminado. Si no corresponden, elimínalos en Nómina > Movimientos / Pagos.`);
  }

  const payrollOverlap = byCategory.get("nomina");
  if (payrollOverlap && payrollTotal) {
    warnings.push(`Hay ${formatMoney(money(payrollOverlap))} en gastos de la categoría Nómina además de los pagos de nómina. Revisa que no sea el mismo pago registrado dos veces.`);
  }
  const supplierOverlap = byCategory.get("proveedores");
  if (supplierOverlap && cost) {
    warnings.push(`Hay ${formatMoney(money(supplierOverlap))} en gastos de la categoría Proveedores además del costo. Revisa que no dupliquen compras de mercancía.`);
  }

  if (fromPurchases && costBasis === "purchases" && cost) {
    warnings.push(`Hay ${formatMoney(money(fromPurchases))} en gastos extraídos de órdenes de compra que también están en el costo por compras. Usa el costo de lo vendido según los recibos para no contarlos dos veces.`);
  }

  const operating = expensesTotal + payrollTotal + staffTotal;
  const netProfit = grossProfit - operating;
  if (!inc.sales) {
    notes.push("Las ventas no están incluidas: el resultado refleja solo los costos y gastos seleccionados.");
  }

  // Partners
  let partners: AccountingResult["partners"] = null;
  if (inc.partners) {
    const active = input.partners
      .filter((p) => !p.deleted && lower(p.status) === "activo" && num(p.percent) > 0)
      .filter((p) => !p.joinedDay || p.joinedDay <= config.to)
      .sort((a, b) => num(b.percent) - num(a.percent) || a.name.localeCompare(b.name, "es"));
    const percents = active.map((p) => num(p.percent));
    const totalPct = Math.round(percents.reduce((s, p) => s + p, 0) * 10000) / 10000;
    const distributable = Math.max(0, netProfit);
    let note: string | null = null;
    let shares = percents.map(() => 0);
    if (!active.length) {
      note = "No hay socios activos con participación para este período.";
    } else if (totalPct > 100) {
      note = `La participación de los socios suma ${formatPercent(totalPct)}. Corrígela en Datos > Socios para calcular el reparto.`;
      warnings.push(note);
    } else if (netProfit <= 0) {
      note = "No hay utilidad neta para repartir en este período.";
    } else {
      shares = splitProfit(distributable, percents);
    }
    const distributed = shares.reduce((s, v) => s + v, 0);
    partners = {
      distributable: money(distributable),
      distributed: money(distributed),
      unassigned: money(distributable - distributed),
      unassignedPercent: totalPct > 100 ? 100 : Math.round((100 - totalPct) * 10000) / 10000,
      shares: active.map((p, i) => ({ name: p.name, percent: percents[i], amount: money(shares[i]) })),
      note,
    };
  }

  const margin = (v: number) => (netSales > 0 ? Math.round((v / netSales) * 10000) / 100 : null);

  return {
    costBasis,
    totals: {
      grossSales: money(sales?.gross ?? 0),
      discounts: money(sales?.discounts ?? 0),
      refunds: money(sales?.refunds ?? 0),
      netSales: money(netSales),
      taxes: money(sales?.taxes ?? 0),
      tips: money(sales?.tips ?? 0),
      cost: money(cost),
      grossProfit: money(grossProfit),
      expenses: money(expensesTotal),
      payroll: money(payrollTotal),
      staffExpenses: money(staffTotal),
      operatingExpenses: money(operating),
      netProfit: money(netProfit),
      grossMargin: margin(grossProfit),
      netMargin: margin(netProfit),
    },
    sales: sales && {
      receipts: sales.saleCount,
      refunds: sales.refundCount,
      collected: money(sales.collected),
      cogs: money(sales.cogs),
      byPayment: sales.byPayment.sorted().map(bucket),
      granularity: sales.granularity,
      byPeriod: sales.byPeriod.sorted("key").map((a) => ({ ...bucket(a), cogs: money(a.extra.cogs ?? 0) })),
      topCostItems: sales.byItem.sorted().filter((a) => a.cents !== 0).map(bucket),
    },
    purchases: purchases && {
      count: purchases.count,
      items: money(purchases.items),
      landed: money(purchases.landed),
      total: money(purchases.total),
      bySupplier: purchases.bySupplier.sorted().map((a) => ({
        ...bucket(a),
        items: money(a.extra.items ?? 0),
        landed: money(a.extra.landed ?? 0),
      })),
      orders: purchases.orders,
    },
    expenses,
    payroll: inc.payroll
      ? {
          count: payrollRows.length,
          byEmployee: byEmployee.sorted().map((a) => ({
            ...bucket(a),
            base: money(a.extra.base ?? 0),
            extras: money(a.extra.extras ?? 0),
            deductions: money(a.extra.deductions ?? 0),
          })),
          rows: payrollRows,
        }
      : null,
    staffExpenses: inc.staffExpenses
      ? {
          count: staffCount,
          byCategory: byStaffCategory.sorted().map(bucket),
          byConcept: byStaffConcept.sorted().map((a) => ({ ...bucket(a), employee: staffEmployee.get(a.key) ?? "" })),
        }
      : null,
    partners,
    warnings,
    notes,
  };
}
