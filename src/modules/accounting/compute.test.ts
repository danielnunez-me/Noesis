import assert from "node:assert/strict";
import { test } from "node:test";
import { computeAccounting, purchaseAmounts, splitProfit, type AccountingInput, type PayrollInput, type PurchaseInput, type ReceiptInput } from "./compute";
import { defaultInclude, parseAccountingConfig, type AccountingConfig } from "./config";
import { renderAccountingPdf } from "./pdf";
import { buildReport } from "./report";

const config = (patch: Partial<AccountingConfig> = {}): AccountingConfig => ({
  from: "2026-01-01",
  to: "2026-01-31",
  include: defaultInclude(),
  costBasis: "purchases",
  ...patch,
});

const receipt = (p: Partial<ReceiptInput>): ReceiptInput => ({
  day: "2026-01-10", type: "SALE", cancelled: false, total: 0, tax: 0, discount: 0, tip: 0, surcharge: 0, payments: [], lines: [], ...p,
});
const po = (p: Partial<PurchaseInput>): PurchaseInput => ({
  day: "2026-01-05", number: "PO1", supplier: "Prov", status: "CLOSED", total: 0, items: 0, landed: 0, receivedQty: 1, orderedQty: 1, lines: [], landedCosts: [], localEdit: false, ...p,
});
const pay = (p: Partial<PayrollInput>): PayrollInput => ({
  day: "2026-01-15", employeeId: "e1", employeeName: "Ana", base: 100, overtime: 0, commissions: 0, bonuses: 0, deductions: 0, net: 100,
  status: "pagado", sourceKind: "nomina_fija", concept: null, staffCategory: null, sourceDeleted: false, deleted: false, ...p,
});

const input: AccountingInput = {
  receipts: [
    receipt({ total: "1180.0000", tax: 180, discount: 100, payments: [{ name: "Efectivo", money_amount: 1180 }], lines: [{ item_name: "A", total_money: 1180, cost_total: 400 }] }),
    receipt({ type: "REFUND", total: 118, tax: 18, lines: [{ item_name: "A", total_money: 118, cost_total: 40 }] }),
    receipt({ total: 999, cancelled: true }),
    receipt({ total: 999, day: "2026-02-01" }),
  ],
  purchases: [
    po({ total: 250, items: 250, landed: 70, landedCosts: [{ amount: 50, status: "RECIEVED" }, { amount: 20, status: "CANCELED" }] }),
    po({ total: 500, items: 500, status: "OPEN", receivedQty: 0 }),
    po({ total: 500, items: 500, status: "CANCELED", receivedQty: 0 }),
  ],
  expenses: [
    { day: "2026-01-02", category: "alquiler", concept: "Local", amount: "100.10", status: "pagado", deleted: false },
    { day: "2026-01-02", category: "alquiler", concept: "Borrado", amount: 50, status: "pagado", deleted: true },
    { day: "2026-01-02", category: "otros", concept: "Anulado", amount: 50, status: "anulado", deleted: false },
    { day: "2026-01-02", category: "otros", concept: "Pendiente", amount: 50, status: "pendiente", deleted: false },
  ],
  payroll: [
    pay({}),
    pay({ sourceKind: null, base: 40, bonuses: 10, net: 50 }),
    pay({ sourceKind: "gastos_personal", base: 0, bonuses: 49.9, net: 49.9, concept: "Seguro", staffCategory: "seguro_medico" }),
    pay({ net: 1000, deleted: true }),
    pay({ net: 1000, status: "pendiente" }),
  ],
  partners: [
    { name: "Uno", percent: "60", status: "activo", joinedDay: null, deleted: false },
    { name: "Dos", percent: "30", status: "activo", joinedDay: "2025-01-01", deleted: false },
    { name: "Tres", percent: "50", status: "activo", joinedDay: null, deleted: true },
    { name: "Cuatro", percent: "50", status: "inactivo", joinedDay: null, deleted: false },
    { name: "Cinco", percent: "50", status: "activo", joinedDay: "2026-03-01", deleted: false },
  ],
  pendingStaff: { count: 0, amount: 0 },
  projectedExpenses: { count: 0, amount: 0 },
};

test("computes the statement without double counting", () => {
  const r = computeAccounting(input, config());
  assert.equal(r.totals.grossSales, 1100);
  assert.equal(r.totals.discounts, 100);
  assert.equal(r.totals.refunds, 100);
  assert.equal(r.totals.netSales, 900);
  assert.equal(r.totals.taxes, 162);
  assert.equal(r.totals.cost, 300);
  assert.equal(r.totals.grossProfit, 600);
  assert.equal(r.totals.expenses, 100.1);
  assert.equal(r.totals.payroll, 150);
  assert.equal(r.totals.staffExpenses, 49.9);
  assert.equal(r.totals.netProfit, 300);
  assert.deepEqual(r.partners!.shares.map((s) => s.amount), [180, 90]);
  assert.equal(r.partners!.unassigned, 30);
});

test("cost basis and omitted sources", () => {
  assert.equal(computeAccounting(input, config({ costBasis: "cogs" })).totals.cost, 360);
  const noPo = computeAccounting(input, config({ include: { ...defaultInclude(), purchases: false, staffExpenses: false } }));
  assert.equal(noPo.costBasis, "cogs");
  assert.equal(noPo.totals.cost, 360);
  assert.equal(noPo.totals.payroll, 150);
  assert.equal(noPo.totals.staffExpenses, 0);
  assert.equal(noPo.purchases, null);
  const noSales = computeAccounting(input, config({ include: { ...defaultInclude(), sales: false } }));
  assert.equal(noSales.totals.netProfit, -600);
  assert.equal(noSales.partners!.distributed, 0);
});

test("cost of goods sold is the default cost basis", () => {
  const body = { from: "2026-01-01", to: "2026-01-31", include: defaultInclude() };
  const parsed = parseAccountingConfig(body);
  assert.ok("config" in parsed);
  assert.equal(parsed.config.costBasis, "cogs");
  const r = computeAccounting(input, parsed.config);
  assert.equal(r.costBasis, "cogs");
  assert.equal(r.totals.cost, 360);
  assert.equal(r.purchases!.total, 300);
  const alt = parseAccountingConfig({ ...body, costBasis: "purchases" });
  assert.ok("config" in alt);
  assert.equal(computeAccounting(input, alt.config).totals.cost, 300);
});

test("purchase edge cases", () => {
  assert.deepEqual(purchaseAmounts(po({ total: 80, items: null, landed: null })), { items: 8000, landed: 0 });
  assert.deepEqual(purchaseAmounts(po({ total: 90, items: 80, localEdit: true })), { items: 9000, landed: 0 });
  assert.deepEqual(
    purchaseAmounts(po({ status: "PARTIAL", items: 100, lines: [{ amount: 100, quantity: 4, received: 1 }] })),
    { items: 2500, landed: 0 },
  );
});

test("tips inside the total are not revenue", () => {
  const r = computeAccounting({ ...input, receipts: [receipt({ total: 110, tip: 10, lines: [{ total_money: 100, cost_total: 1 }] })] }, config());
  assert.equal(r.totals.netSales, 100);
});

test("partner split keeps every cent and rejects over 100%", () => {
  assert.equal(splitProfit(10001, [50, 50]).reduce((a, b) => a + b), 10001);
  assert.deepEqual(splitProfit(100, [33.33, 33.33, 33.34]).reduce((a, b) => a + b), 100);
  const r = computeAccounting({ ...input, partners: input.partners.map((p) => ({ ...p, percent: 70 })) }, config());
  assert.equal(r.partners!.distributed, 0);
  assert.equal(r.warnings.length, 1);
});

test("config validation", () => {
  assert.ok("error" in parseAccountingConfig(config({ to: "2025-12-31" })));
  assert.ok("error" in parseAccountingConfig(config({ from: "2026-02-30" })));
  assert.ok("config" in parseAccountingConfig(config()));
});

test("pdf renders unsupported characters", async () => {
  const result = computeAccounting(input, config());
  const report = buildReport({ businessName: "Café ☕ Ñandú 東京\u200e", storeNames: [], timeZone: "America/Caracas", config: config(), result, generatedAt: new Date(), fingerprint: "x" });
  const pdf = await renderAccountingPdf(report);
  assert.equal(Buffer.from(pdf.slice(0, 5)).toString(), "%PDF-");
});

test("warns when expenses extracted from purchases overlap the purchases cost basis", () => {
  const withImport: AccountingInput = {
    ...input,
    expenses: [{ day: "2026-01-05", category: "limpieza", concept: "Cloro", amount: 50, status: "pagado", deleted: false, sourceKind: "orden_compra" }],
  };
  const warned = (costBasis: AccountingConfig["costBasis"]) =>
    computeAccounting(withImport, config({ costBasis })).warnings.some((w) => w.includes("extraídos de órdenes de compra"));
  assert.equal(warned("purchases"), true);
  assert.equal(warned("cogs"), false);
  assert.equal(computeAccounting(withImport, config()).expenses?.byCategory[0].label, "Limpieza");
});
