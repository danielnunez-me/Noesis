import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { getTableName, is } from "drizzle-orm";
import { PgTable } from "drizzle-orm/pg-core";
import * as schema from "@/lib/db/schema";
import { collectBoPages } from "@/modules/integrations/loyverse/backoffice/client";
import { boFailure } from "@/modules/integrations/loyverse/backoffice/types";
import { LIST_SIG_KEY, decideBoFetch, listSignature, pickRecheck, sameDocument } from "./bo-policy";
import {
  DAY,
  RESUME_OVERLAP_MS,
  TIMECARD_LOOKBACK_MS,
  decideHistoryWrite,
  decodeCoverage,
  encodeCoverage,
  mirrorUnchanged,
  nextWatermark,
  planWindow,
  sameJson,
} from "./sync-policy";
import { SYNC_BLOCKS, SYNC_HISTORY_START, classifyRun, runKind, totalCounts } from "./sync-summary";

const start = new Date(SYNC_HISTORY_START);
const now = new Date("2026-12-30T12:00:00Z");
const wm = new Date("2026-12-20T12:00:00Z");

test("a watermark left by a 30-day load does not hide older history", () => {
  const plan = planWindow({ watermarkAt: wm, coveredFrom: null, hasRows: true, now });
  assert.equal(plan.resumed, false);
  assert.equal(plan.fillingGap, true);
  assert.deepEqual(plan.from, start);
  assert.deepEqual(plan.coverageAfter, start);
});

test("partial coverage is widened to the full window", () => {
  const plan = planWindow({ watermarkAt: wm, coveredFrom: new Date("2026-11-17"), hasRows: true, now });
  assert.equal(plan.resumed, false);
  assert.deepEqual(plan.from, start);
});

test("covered history resumes from the watermark with overlap", () => {
  const plan = planWindow({ watermarkAt: wm, coveredFrom: start, hasRows: true, now });
  assert.equal(plan.resumed, true);
  assert.equal(plan.from.getTime(), wm.getTime() - RESUME_OVERLAP_MS);
});

test("empty mirrors ignore a leftover cursor", () => {
  const plan = planWindow({ watermarkAt: wm, coveredFrom: start, hasRows: false, now });
  assert.equal(plan.resumed, false);
  assert.deepEqual(plan.from, start);
});

test("an earlier explicit start is honored while resuming", () => {
  const plan = planWindow({ since: "2025-06-01T00:00:00Z", watermarkAt: wm, coveredFrom: start, hasRows: true, now });
  assert.equal(plan.resumed, false);
  assert.equal(plan.from.toISOString(), "2025-06-01T00:00:00.000Z");
  assert.throws(() => planWindow({ since: "ayer", watermarkAt: wm, coveredFrom: start, hasRows: true }));
});

test("a shorter full re-sync keeps the earlier coverage", () => {
  const plan = planWindow({ since: "2026-12-01", full: true, watermarkAt: wm, coveredFrom: start, hasRows: true, now });
  assert.deepEqual(plan.from, new Date("2026-12-01"));
  assert.deepEqual(plan.coverageAfter, start);
});

test("resumed shift syncs re-read the covered range to catch late closures", () => {
  const plan = planWindow({ watermarkAt: wm, coveredFrom: start, hasRows: true, rereadAll: true, now });
  assert.equal(plan.resumed, true);
  assert.deepEqual(plan.from, start);
});

test("open timecards extend the resume window", () => {
  const open = new Date("2026-10-01T00:00:00Z");
  const plan = planWindow({ watermarkAt: wm, coveredFrom: start, hasRows: true, overlapMs: TIMECARD_LOOKBACK_MS, reopenFrom: open, now });
  assert.ok(plan.from < open);
});

test("watermarks never move backwards or into the future", () => {
  assert.deepEqual(nextWatermark(wm, new Date("2026-01-05"), now), wm);
  assert.deepEqual(nextWatermark(wm, new Date("2030-01-01"), now), now);
  const plan = planWindow({ watermarkAt: new Date("2030-01-01"), coveredFrom: start, hasRows: true, now });
  assert.ok(plan.from < now);
});

test("coverage marker ignores legacy pagination cursors", () => {
  assert.deepEqual(decodeCoverage(encodeCoverage(start)), start);
  assert.equal(decodeCoverage("abc123"), null);
  assert.equal(decodeCoverage(null), null);
});

const receipt = {
  receipt_number: "1-1",
  created_at: "2026-01-10T10:00:00.000Z",
  updated_at: "2026-01-10T10:00:00.000Z",
  receipt_date: "2026-01-10T10:00:00.000Z",
  total_money: 100,
  cancelled_at: null,
  line_items: [{ item_name: "A", quantity: 1 }],
};

test("unchanged receipts are skipped regardless of key order", () => {
  const reordered = Object.fromEntries(Object.entries(receipt).reverse());
  assert.ok(sameJson(receipt, reordered));
  assert.deepEqual(decideHistoryWrite("receipt", reordered, receipt, true), { action: "skip", reason: "unchanged" });
});

test("older receipt versions cannot overwrite newer ones", () => {
  const stored = { ...receipt, updated_at: "2026-02-01T00:00:00.000Z" };
  assert.deepEqual(decideHistoryWrite("receipt", stored, receipt, true), { action: "skip", reason: "stale" });
});

test("incomplete payloads keep the stored date, total and lines", () => {
  const d = decideHistoryWrite(
    "receipt",
    receipt,
    { receipt_number: "1-1", updated_at: "2026-02-01T00:00:00.000Z", receipt_date: null, line_items: [] },
    true,
  );
  assert.equal(d.action, "update");
  if (d.action !== "update") return;
  assert.equal(d.raw.receipt_date, receipt.receipt_date);
  assert.equal(d.raw.total_money, 100);
  assert.deepEqual(d.raw.line_items, receipt.line_items);
});

test("shift changes are detected without updated_at", () => {
  const open = { id: "s1", opened_at: "2026-12-01T10:00:00Z", closed_at: null };
  assert.equal(decideHistoryWrite("shift", open, { ...open, closed_at: "2026-12-01T20:00:00Z" }, true).action, "update");
  assert.equal(decideHistoryWrite("shift", open, { ...open }, true).action, "skip");
});

test("sync code never deletes shift or receipt history", () => {
  const dir = join(process.cwd(), "src/modules/sync");
  const files = ["loyverse-history.ts", "pull-loyverse.ts", "loyverse-backoffice.ts", "sync-center.ts", "sync-run.ts", "jobs/loyverse-sync.ts"];
  for (const f of files) {
    const src = readFileSync(join(dir, f), "utf8");
    assert.doesNotMatch(src, /\b(db|tx)\s*\.delete\(/, f);
    assert.doesNotMatch(src, /delete\s+from|truncate\s/i, f);
    assert.doesNotMatch(src, /apiPost|apiDelete|writeBoResource/, f);
  }
  const walk = (d: string): string[] =>
    readdirSync(d, { withFileTypes: true }).flatMap((e) =>
      e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [join(d, e.name)] : [],
    );
  for (const f of walk(join(process.cwd(), "src"))) {
    const src = readFileSync(f, "utf8");
    assert.doesNotMatch(src, /\.delete\(\s*mirrored(Receipts|Shifts|ReceiptLines)\b/, f);
    if (!f.endsWith("loyverse-history.ts")) {
      assert.doesNotMatch(src, /\.(insert|update)\(\s*mirrored(Receipts|Shifts|ReceiptLines)\b/, f);
    }
  }
});

const po = { id: 10, order: "PO10", status: "CLOSED", supplier: "ACME", amount: 500, poDate: 1 };
const stored = (row: Record<string, unknown>, extra = {}) => ({ ...row, [LIST_SIG_KEY]: listSignature(row), ...extra });
const decide = (over: Partial<Parameters<typeof decideBoFetch>[0]> = {}) =>
  decideBoFetch({ resource: "purchase_orders", row: po, stored: stored(po), exists: true, complete: true, full: false, enrich: true, ...over });

test("purchase orders: new, changed and unchanged", () => {
  assert.equal(decide({ exists: false }), "fetch");
  assert.equal(decide(), "skip");
  assert.equal(decide({ row: { ...po, supplier: "OTRO" } }), "fetch");
  assert.equal(decide({ row: { ...po, amount: 900 } }), "fetch");
  assert.equal(decide({ complete: false }), "fetch");
  assert.equal(decide({ recheck: true }), "fetch");
  assert.equal(decide({ full: true }), "fetch");
});

test("open purchase orders, counts and timecards are always re-read", () => {
  const pending = { ...po, status: "PENDING" };
  assert.equal(decide({ row: pending, stored: stored(pending) }), "fetch");
  const count = { id: 1, status: "IN_PROGRESS" };
  assert.equal(decide({ resource: "inventory_counts", row: count, stored: stored(count) }), "fetch");
  const tc = { id: 2, isOpened: true };
  assert.equal(decide({ resource: "timecards", row: tc, stored: stored(tc) }), "fetch");
});

test("legacy fingerprints still detect supplier changes", () => {
  const legacy = JSON.stringify({ id: 10, order: "PO10", status: "CLOSED", poDate: 1, expectedDate: null, storeId: null, receivedTotal: null, receivedCurrent: null, amountItems: null, amountLandedCost: null, amount: 500, expired: null, comment: null });
  const old = { ...po, supplier: { id: 3, name: "ACME" }, [LIST_SIG_KEY]: legacy };
  assert.equal(decide({ stored: old }), "skip");
  assert.equal(decide({ stored: old, row: { ...po, supplier: "OTRO" } }), "fetch");
});

test("local edits survive until Loyverse changes the document", () => {
  const local = stored(po, { __localOnly: true });
  assert.equal(decide({ stored: local, recheck: true }), "keep_local");
  assert.equal(decide({ stored: local, row: { ...po, amount: 1 } }), "fetch");
  assert.equal(decide({ stored: local, full: true }), "fetch");
});

test("stock drift is not a document change; line edits are", () => {
  const a = { ...po, items: [{ id: 1, name: "A", inStock: 5 }] };
  assert.ok(sameDocument("purchase_orders", a, { ...po, items: [{ id: 1, name: "A", inStock: 9 }] }));
  assert.ok(!sameDocument("purchase_orders", a, { ...po, items: [{ id: 1, name: "B", inStock: 5 }] }));
});

test("only recent closed documents are re-checked", () => {
  const t = now.getTime();
  const picked = pickRecheck(
    [
      { id: "new", at: new Date(t - DAY), open: false },
      { id: "old", at: new Date(t - 90 * DAY), open: false },
      { id: "open", at: new Date(t - DAY), open: true },
    ],
    t,
  );
  assert.deepEqual([...picked], ["new"]);
});

test("Back Office errors sent with HTTP 200 are failures", async () => {
  assert.equal(boFailure({ result: "error", message: "purchase_order_not_found" }), "purchase_order_not_found");
  assert.equal(boFailure({ result: "ok" }), null);
  await assert.rejects(collectBoPages("/x", {}, async () => ({ json: { result: "error", message: "boom" } })), /boom/);
});

test("Back Office pagination reads every page and rejects truncation", async () => {
  const all = [1, 2, 3, 4, 5].map((id) => ({ id }));
  const fetchPage = async (b: Record<string, unknown>) => ({
    json: { result: "ok", pages: 3, orders: all.slice(Number(b.offset), Number(b.offset) + 2) },
  });
  const res = await collectBoPages("/x", {}, fetchPage, { limit: 2, pageDelayMs: 0 });
  assert.equal(res.rows.length, 5);
  await assert.rejects(collectBoPages("/x", {}, fetchPage, { limit: 2, pageDelayMs: 0, maxPages: 2 }), /incompleta/);
  await assert.rejects(
    collectBoPages("/x", {}, async () => ({ json: { result: "ok", pages: 3, orders: all.slice(0, 2) } }), { limit: 2, pageDelayMs: 0 }),
    /repitió/,
  );
  const empty = await collectBoPages("/x", {}, async () => ({ json: { result: "ok", pages: 0, orders: [] } }));
  assert.equal(empty.rows.length, 0);
});

test("every table listed on a sync card exists", () => {
  const names = new Set(Object.values(schema).filter((v) => is(v, PgTable)).map((t) => getTableName(t as PgTable)));
  for (const b of SYNC_BLOCKS) for (const t of b.tables) assert.ok(names.has(t.table), t.table);
});

test("runs map to their card, including legacy kinds", () => {
  for (const b of SYNC_BLOCKS) {
    for (const mode of ["incremental", "full"] as const) {
      assert.deepEqual(classifyRun(runKind(b.id, mode), {}), { block: b.id, mode });
    }
  }
  assert.equal(classifyRun("incremental", { shiftPages: 1 })?.block, "history");
  assert.deepEqual(totalCounts({ a: { created: 1, updated: 2, skipped: 3 }, b: { created: 1, updated: 0, skipped: 1 } }), { created: 2, updated: 2, skipped: 4 });
});

test("catalog rows with local edits count as changed", () => {
  const row = { name: "Agua", price: "50.0000", raw: { id: "1" }, deletedAt: null, updatedAt: new Date(0) };
  const payload = { name: "Agua", price: "50", sku: undefined, raw: { id: "1" }, deletedAt: null, updatedAt: new Date() };
  assert.equal(mirrorUnchanged(row, payload), true);
  assert.equal(mirrorUnchanged({ ...row, name: "Editado" }, payload), false);
  assert.equal(mirrorUnchanged({ ...row, name: "Editado" }, payload, ["name"]), true);
});
