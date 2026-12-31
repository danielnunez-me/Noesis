import assert from "node:assert/strict";
import { test } from "node:test";
import { NextRequest } from "next/server";
import * as route from "@/app/api/settings/datos/gastos/extraer/route";
import { env } from "@/lib/env";
import { dayInZone } from "@/modules/accounting/load";
import { permissionsForRole } from "@/modules/rbac/permissions";
import { isExpenseCategory } from "./expense-categories";
import {
  classifyExpense,
  flagPossibleDuplicates,
  isMiscItem,
  purchaseCandidates,
  purchasePaymentMethod,
  rangeError,
  shiftCandidates,
  type ExpenseSourceKind,
  type PurchaseSource,
} from "./expense-extraction";
import { expenseExtractionHandlers, importExtraction } from "./expense-extraction-store";

const dayOf = dayInZone("America/Caracas");

function expectAll(kind: ExpenseSourceKind, suggested: boolean, notes: string[], category?: string) {
  for (const n of notes) {
    const c = classifyExpense(kind, n);
    assert.equal(c.suggested, suggested, `${n}: ${c.reason}`);
    assert.ok(isExpenseCategory(c.category));
    if (category) assert.equal(c.category, category, n);
  }
}

test("purchase notes: supplies are suggested, drink inputs are not", () => {
  expectAll("orden_compra", true, ["5 paquete de funda grande a 49", "1 fardo de servilletas", "1fsrdo servilletas", "6 unidad de facturador a 35", "Agua botellón"], "insumos");
  expectAll("orden_compra", true, ["1 galón de Mistolín", "1 paquete de papel toalla", "1 galón de cloro y 1 de mistolin", "fundas zafacon"], "limpieza");
  expectAll("orden_compra", true, ["Propina"], "propinas");
  expectAll("orden_compra", false, [
    "3 paquete de hierba buena", "15 unidad de piña", "5 libra de limones", "3 crema de coco a 155",
    "1 paquete de vasos plásticos", "2 galones de romo", "1 galón de barceló blanco", "Funda de hielo", "40 unidad pila a $99",
  ], "proveedores");
  expectAll("orden_compra", false, ["tenedor (apuntar)", "nómina empleados", "test", "algo raro", "detergente y fruta"]);
});

test("shift notes: tips and small expenses are suggested, other modules are not", () => {
  expectAll("turno", true, ["propina presidente", "propina por tarjeta"], "propinas");
  expectAll("turno", true, ["4 Botellón de agua", "compra de botellones de agua"], "insumos");
  expectAll("turno", false, ["nómina Ana", "adelanto nomina", "doble sueldo", "pago mensual de la comida empleados"], "nomina");
  expectAll("turno", false, ["pago completivo factura", "compra bar", "para pagar fundas de hielo", "compra de pi;a"], "proveedores");
  expectAll("turno", false, ["préstamo Ana", "para cambio de moneda", "", "xyz"]);
});

const po = (p: Partial<PurchaseSource>): PurchaseSource => ({
  externalId: "77", number: "PO1", date: new Date("2026-03-05T04:00:00Z"), status: "CLOSED", supplier: "Prov",
  supplierNote: null, note: "Compra de cloro, dinero de caja", receivedQty: 1, lines: [], landedCosts: [], ...p,
});

test("purchase candidates convert cents and skip cancelled or empty lines", () => {
  assert.ok(isMiscItem({ name: "Varios\u200e" }));
  assert.ok(!isMiscItem({ name: "Varios licores" }));
  const rows = purchaseCandidates(
    po({
      lines: [
        { id: 1, name: "Varios\u200e", amountRaw: 15050, amount: 150.5 },
        { id: 2, name: "Varios", amountRaw: 0, amount: 0 },
        { id: 3, name: "Cerveza", amountRaw: 9000 },
      ],
      landedCosts: [
        { id: 9, name: "piñas", amountRaw: 20000, amount: 200, status: "RECIEVED" },
        { id: 10, name: "cloro", amountRaw: 5000, status: "CANCELED" },
      ],
    }),
    dayOf,
  );
  assert.deepEqual(rows.map((r) => [r.key, r.amount, r.day, r.suggested, r.paymentMethod]), [
    ["orden_compra:77/linea/1", 150.5, "2026-03-05", true, "efectivo"],
    ["orden_compra:77/costo/9", 200, "2026-03-05", false, "efectivo"],
  ]);
  const landedCosts = [{ id: 1, name: "cloro", amount: 10 }];
  assert.equal(purchaseCandidates(po({ status: "OPEN", receivedQty: 0, landedCosts }), dayOf).length, 0);
  assert.equal(purchaseCandidates(po({ status: "CANCELED", landedCosts }), dayOf).length, 0);
  assert.equal(purchaseCandidates(po({ note: "Pago doble sueldo", landedCosts }), dayOf)[0].suggested, false);
  assert.equal(purchasePaymentMethod("", "VIA DE PAGOS: Transferencias"), "transferencia");
  assert.equal(purchasePaymentMethod("", ""), "otro");
});

test("shift candidates use the local day of each payout and stable ids", () => {
  const out = { type: "PAY_OUT", money_amount: 300, comment: " propina ", created_at: "2026-03-06T02:00:00.000Z", employee_id: "e1" };
  const shift = { externalId: "s1", openedAt: new Date("2026-03-05T13:00:00Z"), closedAt: null, employeeId: "e2", cashMovements: [{ type: "PAY_IN", money_amount: 50 }, out, out] };
  const rows = shiftCandidates(shift, dayOf, (id) => ({ e1: "Ana" })[id]);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].day, "2026-03-05");
  assert.equal(rows[0].party, "Ana");
  assert.equal(rows[0].concept, "Propina");
  assert.notEqual(rows[0].key, rows[1].key);
  assert.equal(shiftCandidates({ ...shift, cashMovements: [out] }, dayOf, () => undefined)[0].key, rows[0].key);

  const [dup] = flagPossibleDuplicates(rows, [{ day: "2026-03-06", amount: 300, concept: "Otra", recurring: false }]);
  assert.equal(dup.suggested, false);
});

test("ranges are validated", () => {
  assert.equal(rangeError("2026-01-01", "2026-12-31"), null);
  assert.ok(rangeError("2026-02-30", "2026-03-01"));
  assert.ok(rangeError("2026-03-01", "2026-02-01"));
  assert.ok(rangeError("2020-01-01", "2026-01-01"));
});

const get = (q = "from=2026-01-01&to=2026-01-31&tenantId=other") => new NextRequest(`http://x/api?${q}`);
const post = (body: unknown) => new NextRequest("http://x/api", { method: "POST", body: JSON.stringify(body) });

test("handlers require the expense permission and use the session tenant", async () => {
  assert.equal(typeof route.GET, "function");
  assert.equal(typeof route.POST, "function");
  const saved = { ...env.loyverse };
  Object.assign(env.loyverse, { accessToken: "", email: "", password: "" });
  try {
    const calls: string[] = [];
    const store = {
      preview: async (t: string) => (calls.push(t), { from: "", to: "", candidates: [], imported: 0, importedDeleted: 0 }),
      save: async (t: string, u: string | null) => (calls.push(`${t}/${u}`), { created: 0, skipped: 0, missing: 0, from: null, to: null }),
    };
    const as = (role: "cashier" | "custom" | "manager" | "accountant" | null) =>
      expenseExtractionHandlers(async () => (role ? { userId: "u1", tenantId: "t1", permissions: permissionsForRole(role) } : null), store);
    for (const [role, status] of [[null, 401], ["cashier", 403], ["custom", 403]] as const) {
      assert.equal((await as(role).GET(get())).status, status);
      assert.equal((await as(role).POST(post({}))).status, status);
    }
    assert.equal(calls.length, 0);
    assert.equal((await as("manager").GET(get())).status, 200);
    assert.equal((await as("accountant").POST(post({ tenantId: "other" }))).status, 200);
    assert.deepEqual(calls, ["t1", "t1/u1"]);
    assert.equal((await as("manager").POST(post([]))).status, 400);
  } finally {
    Object.assign(env.loyverse, saved);
  }
});

test("import rejects invalid input before touching the database", async () => {
  const base = { from: "2026-01-01", to: "2026-01-31" };
  for (const items of [[], [{ key: "k", concept: " ", category: "insumos" }], [{ key: "k", concept: "a", category: "nope" }]]) {
    await assert.rejects(importExtraction("t1", null, { ...base, items }), { status: 400 });
  }
});
