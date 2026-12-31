/**
 * Runs the real sync engines against Postgres with fake Loyverse sources.
 * Opt in with SYNC_TEST_DATABASE_URL (a migrated scratch database).
 * Uses its own throwaway tenant.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, test } from "node:test";
import { eq } from "drizzle-orm";
import type { BoSource } from "./loyverse-backoffice";
import type { HistorySource } from "./loyverse-history";
import type { BoSyncResource } from "./bo-policy";

const url = process.env.SYNC_TEST_DATABASE_URL;
const skip = url ? false : "SYNC_TEST_DATABASE_URL not set";
if (url) process.env.DATABASE_URL = url;

type Json = Record<string, unknown>;
const tenantId = `test_${randomUUID()}`;
const connectionId = `${tenantId}_c`;
const ctx = { tenantId, connectionId };

async function mods() {
  const [{ getDb }, schema, history, bo, run] = await Promise.all([
    import("@/lib/db/client"),
    import("@/lib/db/schema"),
    import("./loyverse-history"),
    import("./loyverse-backoffice"),
    import("./sync-run"),
  ]);
  return { db: getDb(), schema, history, bo, run };
}

before(async () => {
  if (!url) return;
  const { db, schema } = await mods();
  await db.insert(schema.tenants).values({ id: tenantId, name: "Test", slug: tenantId });
  await db.insert(schema.posConnections).values({ id: connectionId, tenantId });
});

after(async () => {
  if (!url) return;
  const { db, schema } = await mods();
  await db.delete(schema.tenants).where(eq(schema.tenants.id, tenantId));
  await db.$client.end();
});

const rcpt = (n: string, at: string, extra: Json = {}): Json => ({
  receipt_number: n,
  receipt_type: "SALE",
  created_at: at,
  updated_at: at,
  receipt_date: at,
  total_money: 50,
  cancelled_at: null,
  line_items: [{ item_id: "i1", item_name: "Agua", quantity: 1, price: 50 }],
  payments: [{ name: "Efectivo", money_amount: 50 }],
  ...extra,
});

function fakeApi(data: { shifts: Json[]; receipts: Json[] }, opts: { failOnPage?: number } = {}) {
  const queries: Record<string, string | undefined>[] = [];
  const source: HistorySource = async (_t, _p, key, query, o) => {
    queries.push({ key, ...query });
    const field = key === "shifts" ? "opened_at" : query?.updated_at_min ? "updated_at" : "created_at";
    const min = Date.parse((query?.updated_at_min ?? query?.created_at_min)!);
    const rows = data[key as "shifts" | "receipts"]
      .filter((r) => r[field] == null || Date.parse(String(r[field])) >= min)
      .sort((a, b) => Date.parse(String(b[field])) - Date.parse(String(a[field])));
    let page = 0;
    do {
      page += 1;
      if (opts.failOnPage === page) throw new Error("Loyverse API /receipts 500: caído");
      const more = page * 2 < rows.length ? "next" : null;
      await o.onPage(rows.slice((page - 1) * 2, page * 2), { page, nextCursor: more });
      if (!more) return { pages: page, nextCursor: null };
      if (page >= (o.maxPages ?? 500)) return { pages: page, nextCursor: more };
    } while (true);
  };
  return { source, queries };
}

test("history: interrupted load, gap recovery, idempotence and preservation", { skip }, async () => {
  const { db, schema, history, run } = await mods();
  const data = {
    shifts: [
      { id: "s1", opened_at: "2026-01-05T10:00:00.000Z", closed_at: "2026-01-05T20:00:00.000Z" },
      { id: "s2", opened_at: "2026-12-01T10:00:00.000Z", closed_at: null },
    ] as Json[],
    receipts: [
      rcpt("1", "2026-01-05T12:00:00.000Z"),
      rcpt("2", "2026-06-05T12:00:00.000Z"),
      rcpt("3", "2026-12-01T12:00:00.000Z"),
      rcpt("4", "2026-12-02T12:00:00.000Z"),
    ],
  };
  const receipts = () => db.select().from(schema.mirroredReceipts).where(eq(schema.mirroredReceipts.tenantId, tenantId));
  const lines = () => db.select().from(schema.mirroredReceiptLines).where(eq(schema.mirroredReceiptLines.tenantId, tenantId));

  // Interrupted first load leaves only the newest receipts.
  const broken = await history.pullLoyverseHistory({ ...ctx, resources: ["receipts"], source: fakeApi(data, { failOnPage: 2 }).source });
  assert.equal(broken.ok, false);
  assert.match(broken.message, /caído/);
  assert.equal((await receipts()).length, 2);

  // Same state the old 30-day backfill left behind.
  await run.writeCursor({ ...ctx, resource: "receipts", cursor: null, watermarkAt: new Date("2026-12-02T12:00:00Z") });

  const truncated = await history.pullLoyverseHistory({ ...ctx, resources: ["receipts"], maxPages: 1, source: fakeApi(data).source });
  assert.equal(truncated.ok, false);
  assert.equal((await run.readCursor(connectionId, "receipts"))?.cursor, null);

  const filled = await history.pullLoyverseHistory({ ...ctx, source: fakeApi(data).source });
  assert.equal(filled.ok, true, filled.message);
  assert.deepEqual(filled.summary.receipts, { created: 2, updated: 0, skipped: 2 });
  assert.equal((await receipts()).length, 4);

  const again = fakeApi(data);
  const inc = await history.pullLoyverseHistory({ ...ctx, source: again.source });
  assert.equal(inc.resumed, true);
  assert.equal(again.queries.find((q) => q.key === "shifts")!.created_at_min, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(inc.summary.shifts, { created: 0, updated: 0, skipped: 2 });

  // A long-open shift appears only after it closes.
  data.shifts.push({ id: "s3", opened_at: "2026-03-01T10:00:00.000Z", closed_at: "2026-12-02T10:00:00.000Z" });
  const late = await history.pullLoyverseHistory({ ...ctx, resources: ["shifts"], source: fakeApi(data).source });
  assert.deepEqual(late.summary.shifts, { created: 1, updated: 0, skipped: 2 });

  const full = await history.pullLoyverseHistory({ ...ctx, forceFull: true, source: fakeApi(data).source });
  assert.deepEqual(full.summary.receipts, { created: 0, updated: 0, skipped: 4 });
  assert.deepEqual(full.summary.receiptLines, { created: 0, updated: 0, skipped: 4 });

  // Loyverse stops returning January and sends a degraded June receipt.
  data.receipts = [
    rcpt("2", "2026-06-05T12:00:00.000Z", { updated_at: "2026-12-03T00:00:00.000Z", receipt_date: null, created_at: null, line_items: [] }),
    ...data.receipts.slice(2),
  ];
  data.shifts = [];
  const degraded = await history.pullLoyverseHistory({ ...ctx, forceFull: true, source: fakeApi(data).source });
  assert.equal(degraded.ok, true, degraded.message);
  const rows = await receipts();
  assert.equal(rows.length, 4);
  assert.equal(rows.find((r) => r.externalId === "2")!.receiptDate!.toISOString(), "2026-06-05T12:00:00.000Z");
  assert.equal((await lines()).length, 4);
  assert.equal((await db.select().from(schema.mirroredShifts).where(eq(schema.mirroredShifts.tenantId, tenantId))).length, 3);
});

test("back office: updates, failed detail, isolation and fixed hours range", { skip }, async () => {
  const { db, schema, bo } = await mods();
  const t = Date.now() - 2 * 86_400_000;
  const lists: Record<BoSyncResource, Json[]> = {
    purchase_orders: [{ id: 1, order: "PO1", status: "PENDING", poDate: t, supplier: "ACME", amount: 1000 }],
    stock_adjustments: [{ id: 2, number: "SA1", date: t, reason: "LOSS", quantityAdjusted: 1000 }],
    inventory_counts: [{ id: 3, code: "IC1", created: t, status: "IN_PROGRESS" }],
    timecards: [{ id: 4, merchantName: "Ana", clockIn: t, clockOut: null, isOpened: true, totalHours: 3_600_000 }],
    timeclock: [{ merchantId: 9, merchantName: "Ana", totalHours: 7_200_000 }],
  };
  let counted = 1000;
  let failDetail = false;
  let failList: BoSyncResource | null = null;
  const periods: Partial<Record<BoSyncResource, number>> = {};
  const source: BoSource = {
    connect: async () => true,
    list: async (r, p) => {
      if (p) periods[r] = p.startDate;
      if (failList === r) return { ok: false, rows: [], raw: {}, message: "lista caída" };
      return { ok: true, rows: lists[r], raw: {} };
    },
    detail: async (r, id) => {
      const row = lists[r].find((x) => String(x.id) === id)!;
      if (r === "purchase_orders") {
        if (failDetail) return { json: { result: "error", message: "purchase_order_not_found" } };
        return { json: { result: "ok", supplier: { id: 7, name: "ACME" }, orderData: { ...row, amount: 0 }, items: [{ id: 1, name: "A", quantity: 1000, amount: 1000 }], landedCosts: [] } };
      }
      if (r === "stock_adjustments") return { json: { result: "ok", adjustData: { ...row, merchantName: "Ana" }, items: [{ quantity: 1000, cost: 100 }] } };
      if (r === "inventory_counts") return { json: { result: "ok", ...row, merchantName: "Ana", items: [{ expected: 2000, count: counted }] } };
      return { json: { result: "ok", ...row, merchantId: 9, historyEvents: [{ eventType: "CLOCKIN_POS", editDate: t }] } };
    },
  };
  const sync = () => bo.pullLoyverseBackoffice({ ...ctx, source });
  const pos = () => db.select().from(schema.mirroredBoPurchaseOrders).where(eq(schema.mirroredBoPurchaseOrders.tenantId, tenantId));

  const first = await sync();
  assert.equal(first.ok, true, first.message);
  assert.equal(first.summary.purchase_orders.created, 1);
  const jan = Date.parse("2026-01-01T00:00:00.000Z");
  assert.equal(periods.timecards, jan);

  const second = await sync();
  assert.deepEqual(second.summary.purchase_orders, { created: 0, updated: 0, skipped: 1 });
  assert.equal(periods.timeclock, jan);
  assert.ok(periods.timecards! > jan);

  lists.purchase_orders[0] = { ...lists.purchase_orders[0], status: "CLOSED" };
  failDetail = true;
  counted = 2000;
  const third = await sync();
  assert.equal(third.ok, false);
  assert.match(third.message, /purchase_order_not_found/);
  assert.equal(third.summary.inventory_counts.updated, 1);
  assert.equal((await pos())[0].lines!.length, 1);

  failDetail = false;
  failList = "stock_adjustments";
  const fourth = await sync();
  assert.match(fourth.message, /lista caída/);
  assert.equal(fourth.summary.purchase_orders.updated, 1);
  assert.equal((await pos())[0].status, "CLOSED");

  const tcs = await db.select().from(schema.mirroredBoTimecards).where(eq(schema.mirroredBoTimecards.tenantId, tenantId));
  assert.equal(tcs.find((r) => r.kind === "timeclock_row")!.employeeName, "Ana");
});
