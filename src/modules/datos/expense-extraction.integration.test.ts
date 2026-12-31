/**
 * Imports extracted expenses into Postgres. Opt in with SYNC_TEST_DATABASE_URL
 * (a migrated scratch database). Uses its own throwaway tenants.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { eq, inArray } from "drizzle-orm";

const url = process.env.SYNC_TEST_DATABASE_URL;
const skip = url ? false : "SYNC_TEST_DATABASE_URL not set";
if (url) process.env.DATABASE_URL = url;

const a = `test_${randomUUID()}`;
const b = `test_${randomUUID()}`;
const range = { from: "2026-03-01", to: "2026-03-31" };

async function mods() {
  const [{ getDb }, schema, store] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("./expense-extraction-store"),
  ]);
  return { db: getDb(), schema, store };
}

before(async () => {
  if (!url) return;
  const { db, schema } = await mods();
  for (const tenantId of [a, b]) {
    const connectionId = `${tenantId}_c`;
    await db.insert(schema.tenants).values({ id: tenantId, name: "Test", slug: tenantId });
    await db.insert(schema.posConnections).values({ id: connectionId, tenantId });
    await db.insert(schema.mirroredShifts).values({
      id: `${tenantId}_s`, tenantId, connectionId, externalId: "s1",
      openedAt: new Date("2026-03-10T13:00:00Z"), closedAt: new Date("2026-03-11T02:00:00Z"),
      cashMovements: [{ type: "PAY_OUT", money_amount: 250, comment: "propina", created_at: "2026-03-11T01:00:00Z" }],
    });
    await db.insert(schema.mirroredBoPurchaseOrders).values({
      id: `${tenantId}_p`, tenantId, connectionId, externalId: tenantId === a ? "p1" : "p2", documentNumber: "PO9",
      status: "CLOSED", supplierName: "Prov", documentDate: new Date("2026-03-12T04:00:00Z"),
      landedCosts: [{ id: 5, name: "cloro", amount: 120.5, amountRaw: 12050, status: "RECIEVED" }],
    });
  }
});

after(async () => {
  if (!url) return;
  const { db, schema } = await mods();
  await db.delete(schema.tenants).where(inArray(schema.tenants.id, [a, b]));
  await db.$client.end();
});

test("import takes date and amount from the source and never duplicates", { skip }, async () => {
  const { db, schema, store } = await mods();
  const preview = await store.previewExtraction(a, range.from, range.to);
  assert.equal(preview.candidates.length, 2);
  const items = preview.candidates.map((c) => ({ key: c.key, concept: "Editado", category: "otros", amount: 1, day: "2026-03-30" }));

  const [r1, r2] = await Promise.all([
    store.importExtraction(a, null, { ...range, items }),
    store.importExtraction(a, null, { ...range, items }),
  ]);
  assert.equal(r1.created + r2.created, 2);
  assert.equal(r1.skipped + r2.skipped, 2);

  const rows = await db.select().from(schema.expenses).where(eq(schema.expenses.tenantId, a));
  assert.deepEqual(rows.map((r) => `${r.expenseDate.toISOString()} ${Number(r.amount)} ${r.concept}`).sort(), [
    "2026-03-10T12:00:00.000Z 250 Editado",
    "2026-03-12T12:00:00.000Z 120.5 Editado",
  ]);
  await assert.rejects(db.insert(schema.expenses).values({ ...rows[0], id: randomUUID() }));

  await db.update(schema.expenses).set({ deletedAt: new Date() }).where(eq(schema.expenses.id, rows[0].id));
  const again = await store.previewExtraction(a, range.from, range.to);
  assert.deepEqual([again.candidates.length, again.imported, again.importedDeleted], [0, 2, 1]);

  // Another tenant keeps its own copy and cannot reach this tenant's sources.
  assert.equal((await store.previewExtraction(b, range.from, range.to)).candidates.length, 2);
  const foreign = await store.importExtraction(b, null, { ...range, items: [{ key: "orden_compra:p1/costo/5", concept: "x", category: "otros" }] });
  assert.deepEqual([foreign.created, foreign.missing], [0, 1]);
});

test("skipped suggestions are remembered per tenant until a similar one is imported", { skip }, async () => {
  const { db, schema, store } = await mods();
  const april = { from: "2026-04-01", to: "2026-04-30" };
  const pay = (day: number, comment: string, amount = 300) => ({
    type: "PAY_OUT", money_amount: amount, comment, created_at: `2026-04-${String(day).padStart(2, "0")}T16:00:00Z`,
  });
  for (const tenantId of [a, b]) {
    await db.insert(schema.mirroredShifts).values({
      id: `${tenantId}_s2`, tenantId, connectionId: `${tenantId}_c`, externalId: "s2",
      openedAt: new Date("2026-04-01T13:00:00Z"), closedAt: new Date("2026-04-20T02:00:00Z"),
      cashMovements: [pay(2, "botellon de agua"), pay(3, "2 botellones"), pay(4, "cloro", 777), pay(5, "nomina"), pay(6, "servilletas"), pay(7, "escoba")],
    });
  }
  await db.insert(schema.expenses).values({ id: randomUUID(), tenantId: a, expenseDate: new Date("2026-04-04T12:00:00Z"), concept: "Manual", amount: "777" });
  const view = async (t = a) => new Map((await store.previewExtraction(t, april.from, april.to)).candidates.map((c) => [c.original, c]));
  const first = await view();
  const key = (n: string) => first.get(n)!.key;
  assert.ok(first.get("cloro")!.possibleDuplicate);

  // Nothing selected; duplicates, rule exclusions and unknown keys teach nothing.
  const r = await store.importExtraction(a, null, { ...april, items: [], skipped: [key("botellon de agua"), key("cloro"), key("nomina"), "turno:nope"] });
  assert.deepEqual([r.created, r.learned], [0, 1]);
  const stored = await db.select().from(schema.expenseExtractionSkips).where(eq(schema.expenseExtractionSkips.tenantId, a));
  assert.deepEqual(stored.map((s) => s.note), ["botellon de agua"]);

  const second = await view();
  assert.ok(second.get("2 botellones")!.learned && !second.get("2 botellones")!.suggested);
  assert.ok(second.get("servilletas")!.suggested);
  assert.ok((await view(b)).get("2 botellones")!.suggested);

  const item = (n: string) => ({ key: key(n), concept: "Otro nombre", category: "otros" });
  // Another tenant importing the same note leaves this tenant's memory alone.
  assert.equal((await store.importExtraction(b, null, { ...april, items: [item("2 botellones")] })).forgotten, 0);
  const undo = await store.importExtraction(a, null, { ...april, items: [item("2 botellones")], skipped: [key("escoba")] });
  assert.deepEqual([undo.created, undo.forgotten, undo.learned], [1, 1, 1]);
  const third = await view();
  assert.ok(third.get("botellon de agua")!.suggested);
  assert.ok(third.get("escoba")!.learned);
});
