/**
 * Pull Loyverse Back Office resources → Postgres mirrors (upsert, no dupes).
 */
import { createHash, randomUUID } from "node:crypto";
import { eq, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  mirroredBoInventoryCounts,
  mirroredBoPurchaseOrders,
  mirroredBoStockAdjustments,
  mirroredBoTimecards,
  syncRuns,
} from "@/lib/db/schema";
import { isLoyverseBackofficeConfigured } from "@/lib/env";
import {
  getPurchaseOrderDetail,
  getStockAdjustmentDetail,
  getInventoryCountDetail,
  getTimecardById,
  listInventoryCounts,
  listPurchaseOrders,
  listStockAdjustments,
  listTimecards,
  listTimeclockReport,
  ensureBoSession,
  type BoJson,
  asArray,
  asNumber,
  asRecord,
  asString,
  pickExternalId,
} from "@/modules/integrations/loyverse/backoffice";

export type BoSyncResource =
  | "purchase_orders"
  | "stock_adjustments"
  | "inventory_counts"
  | "timecards"
  | "timeclock";

export type BoSyncProgress = {
  resource: BoSyncResource | "all";
  phase: "start" | "page" | "done" | "error";
  upserted?: number;
  message: string;
};

function stableId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

function asDate(v: unknown): Date | null {
  if (typeof v === "number" && Number.isFinite(v)) {
    // Loyverse often uses epoch millis or seconds.
    const ms = v > 1e12 ? v : v > 1e9 ? v : v * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  if (typeof v === "string" && v.trim()) {
    const d = new Date(v);
    return Number.isNaN(d.getTime()) ? null : d;
  }
  return null;
}

function numStr(v: unknown): string | null {
  const n = asNumber(v);
  return n == null ? null : String(n);
}

function storeFields(row: BoJson) {
  const outlet = asRecord(row.outlet) ?? asRecord(row.store);
  return {
    storeExternalId:
      pickExternalId(row, "outletId", "storeId", "merchantId") ??
      (outlet ? pickExternalId(outlet, "id", "uuid") : null),
    storeName:
      asString(row.outletName) ??
      asString(row.storeName) ??
      // List payloads often put the store name in a bare string field.
      asString(row.store) ??
      asString(row.outlet) ??
      (outlet ? asString(outlet.name) : null),
  };
}

function lineArray(row: BoJson): Record<string, unknown>[] {
  const candidates = [
    row.items,
    row.lines,
    row.wares,
    row.orderItems,
    row.adjustmentItems,
  ];
  for (const c of candidates) {
    const arr = asArray(c)
      .map((x) => asRecord(x))
      .filter((x): x is BoJson => Boolean(x));
    if (arr.length) return arr;
  }
  return [];
}

/** Detail endpoints that return a bare line array. */
function linesFromDetailJson(json: unknown): Record<string, unknown>[] {
  if (Array.isArray(json)) {
    return json
      .map((x) => asRecord(x))
      .filter((x): x is BoJson => Boolean(x));
  }
  const root = asRecord(json);
  if (!root) return [];
  return lineArray(root);
}

/**
 * getPurchaseOrderDetail → { result, supplier, orderData, items, landedCosts }
 */
function mergePurchaseOrderDetail(listRow: BoJson, json: unknown): BoJson {
  const body = asRecord(json);
  if (!body) return listRow;
  const orderData = asRecord(body.orderData) ?? {};
  const supplier = asRecord(body.supplier);
  const items = asArray(body.items)
    .map((x) => asRecord(x))
    .filter((x): x is BoJson => Boolean(x));
  const landedCosts = asArray(body.landedCosts)
    .map((x) => asRecord(x))
    .filter((x): x is BoJson => Boolean(x));
  return {
    ...listRow,
    ...orderData,
    supplier: supplier ?? listRow.supplier,
    items: items.length ? items : listRow.items,
    landedCosts,
  };
}

/** ownercab totalHours is milliseconds (not hours). */
function hoursFromBoDuration(row: BoJson): string | null {
  const raw = asNumber(row.totalHours) ?? asNumber(row.hours) ?? asNumber(row.duration);
  if (raw == null) return null;
  // Values >> 24 are almost certainly ms (e.g. 5583849 ≈ 1.55h).
  if (Math.abs(raw) > 48) return String(raw / 3_600_000);
  return String(raw);
}

function asBool(v: unknown): boolean | null {
  if (typeof v === "boolean") return v;
  return null;
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

export async function pullLoyverseBackoffice(params: {
  tenantId: string;
  connectionId: string;
  resources?: BoSyncResource[];
  enrichDetails?: boolean;
  onProgress?: (p: BoSyncProgress) => void | Promise<void>;
}): Promise<{
  ok: boolean;
  message: string;
  stats: Record<string, number>;
}> {
  if (!isLoyverseBackofficeConfigured()) {
    return {
      ok: false,
      message:
        "Configura LOYVERSE_EMAIL y LOYVERSE_PASSWORD (secretos / env) para sincronizar Back Office.",
      stats: {},
    };
  }

  const resources = params.resources?.length
    ? params.resources
    : ([
        "purchase_orders",
        "stock_adjustments",
        "inventory_counts",
        "timecards",
        "timeclock",
      ] as BoSyncResource[]);
  const enrich = params.enrichDetails !== false;
  const emit = async (p: BoSyncProgress) => {
    await params.onProgress?.(p);
  };

  const db = getDb();
  const runId = randomUUID();
  await db.insert(syncRuns).values({
    id: runId,
    tenantId: params.tenantId,
    connectionId: params.connectionId,
    kind: "backoffice",
    status: "running",
    startedAt: new Date(),
  });

  const stats: Record<string, number> = {
    purchase_orders: 0,
    stock_adjustments: 0,
    inventory_counts: 0,
    timecards: 0,
    timeclock: 0,
  };

  try {
    const session = await ensureBoSession();
    await emit({
      resource: "all",
      phase: "start",
      message: `Back Office sesión OK (${session.emailHint})`,
    });

    if (resources.includes("purchase_orders")) {
      await emit({
        resource: "purchase_orders",
        phase: "start",
        message: "Descargando órdenes de compra…",
      });
      const list = await listPurchaseOrders();
      const values = [];
      for (const row of list.rows) {
        const ext = pickExternalId(row, "id", "orderId", "uuid");
        if (!ext) continue;
        let detail = row;
        if (enrich) {
          try {
            const d = await getPurchaseOrderDetail(ext);
            detail = mergePurchaseOrderDetail(row, d.json);
          } catch {
            /* keep list row */
          }
        }
        const store = storeFields(detail);
        const supplier =
          asRecord(detail.supplier) ?? asRecord(detail.provider);
        const landedCosts = asArray(detail.landedCosts)
          .map((x) => asRecord(x))
          .filter((x): x is BoJson => Boolean(x));
        values.push({
          id: stableId("bo_po", params.tenantId, ext),
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          documentNumber: asString(detail.order) ?? asString(detail.number),
          status: asString(detail.status) ?? asString(detail.state),
          ...store,
          storeAddress: asString(detail.storeAddress),
          storePhone: asString(detail.storePhone),
          note:
            asString(detail.comment) ??
            asString(detail.notes) ??
            asString(detail.note),
          documentDate:
            asDate(detail.poDate) ??
            asDate(detail.poDateTS) ??
            asDate(detail.orderDate) ??
            asDate(detail.date) ??
            asDate(detail.createdAt) ??
            asDate(detail.created),
          supplierExternalId:
            pickExternalId(detail, "supplierId") ??
            (supplier ? pickExternalId(supplier, "id") : null),
          supplierName:
            asString(detail.supplierName) ??
            asString(detail.supplier) ??
            (supplier ? asString(supplier.name) : null),
          expectedAt:
            asDate(detail.expectedDate) ??
            asDate(detail.expectedDateTS) ??
            asDate(detail.expectedOn),
          completedAt: asDate(detail.completedDate),
          totalAmount:
            numStr(detail.total) ??
            numStr(detail.totalAmount) ??
            numStr(detail.amount) ??
            numStr(detail.sum),
          receivedTotal: numStr(detail.receivedTotal),
          receivedCurrent: numStr(detail.receivedCurrent),
          amountItems: numStr(detail.amountItems),
          amountLandedCost: numStr(detail.amountLandedCost),
          expired: asBool(detail.expired),
          merchantName: asString(detail.merchantName),
          merchantEmail: asString(detail.merchantEmail),
          landedCosts,
          lines: lineArray(detail),
          raw: detail,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      for (const batch of chunk(values, 50)) {
        if (!batch.length) continue;
        await db
          .insert(mirroredBoPurchaseOrders)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              mirroredBoPurchaseOrders.tenantId,
              mirroredBoPurchaseOrders.externalId,
            ],
            set: {
              documentNumber: sql`excluded.document_number`,
              status: sql`excluded.status`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              storeAddress: sql`excluded.store_address`,
              storePhone: sql`excluded.store_phone`,
              note: sql`excluded.note`,
              documentDate: sql`excluded.document_date`,
              supplierExternalId: sql`excluded.supplier_external_id`,
              supplierName: sql`excluded.supplier_name`,
              expectedAt: sql`excluded.expected_at`,
              completedAt: sql`excluded.completed_at`,
              totalAmount: sql`excluded.total_amount`,
              receivedTotal: sql`excluded.received_total`,
              receivedCurrent: sql`excluded.received_current`,
              amountItems: sql`excluded.amount_items`,
              amountLandedCost: sql`excluded.amount_landed_cost`,
              expired: sql`excluded.expired`,
              merchantName: sql`excluded.merchant_name`,
              merchantEmail: sql`excluded.merchant_email`,
              landedCosts: sql`excluded.landed_costs`,
              lines: sql`excluded.lines`,
              raw: sql`excluded.raw`,
              connectionId: sql`excluded.connection_id`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
        stats.purchase_orders += batch.length;
      }
      await emit({
        resource: "purchase_orders",
        phase: "done",
        upserted: stats.purchase_orders,
        message: `Órdenes de compra: ${stats.purchase_orders}`,
      });
    }

    if (resources.includes("stock_adjustments")) {
      await emit({
        resource: "stock_adjustments",
        phase: "start",
        message: "Descargando ajustes de stock…",
      });
      const list = await listStockAdjustments();
      const values = [];
      for (const row of list.rows) {
        const ext = pickExternalId(row, "id", "orderId", "uuid");
        if (!ext) continue;
        let detail: BoJson = { ...row };
        if (enrich) {
          try {
            const d = await getStockAdjustmentDetail(ext);
            const lines = linesFromDetailJson(d.json);
            if (lines.length) detail = { ...detail, lines, items: lines };
          } catch {
            /* keep list */
          }
        }
        const store = storeFields(detail);
        const emp = asRecord(detail.employee) ?? asRecord(detail.merchant);
        values.push({
          id: stableId("bo_adj", params.tenantId, ext),
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          documentNumber: asString(detail.number) ?? asString(detail.code),
          status: asString(detail.status) ?? asString(detail.state),
          ...store,
          note: asString(detail.comment) ?? asString(detail.notes),
          documentDate:
            asDate(detail.date) ??
            asDate(detail.createdAt) ??
            asDate(detail.created),
          reason: asString(detail.reason) ?? asString(detail.reasonName),
          quantityAdjusted: numStr(detail.quantityAdjusted),
          employeeExternalId:
            pickExternalId(detail, "employeeId", "merchantId") ??
            (emp ? pickExternalId(emp, "id") : null),
          employeeName:
            asString(detail.employeeName) ??
            (emp ? asString(emp.name) : null),
          lines: lineArray(detail),
          raw: detail,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      for (const batch of chunk(values, 50)) {
        if (!batch.length) continue;
        await db
          .insert(mirroredBoStockAdjustments)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              mirroredBoStockAdjustments.tenantId,
              mirroredBoStockAdjustments.externalId,
            ],
            set: {
              documentNumber: sql`excluded.document_number`,
              status: sql`excluded.status`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              note: sql`excluded.note`,
              documentDate: sql`excluded.document_date`,
              reason: sql`excluded.reason`,
              quantityAdjusted: sql`excluded.quantity_adjusted`,
              employeeExternalId: sql`excluded.employee_external_id`,
              employeeName: sql`excluded.employee_name`,
              lines: sql`excluded.lines`,
              raw: sql`excluded.raw`,
              connectionId: sql`excluded.connection_id`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
        stats.stock_adjustments += batch.length;
      }
      await emit({
        resource: "stock_adjustments",
        phase: "done",
        upserted: stats.stock_adjustments,
        message: `Ajustes de stock: ${stats.stock_adjustments}`,
      });
    }

    if (resources.includes("inventory_counts")) {
      await emit({
        resource: "inventory_counts",
        phase: "start",
        message: "Descargando recuentos…",
      });
      const list = await listInventoryCounts();
      const values = [];
      for (const row of list.rows) {
        const ext = pickExternalId(row, "id", "orderId", "uuid");
        if (!ext) continue;
        let detail: BoJson = { ...row };
        if (enrich) {
          try {
            const d = await getInventoryCountDetail(ext);
            const lines = linesFromDetailJson(d.json);
            if (lines.length) detail = { ...detail, lines, items: lines };
          } catch {
            /* keep list */
          }
        }
        const store = storeFields(detail);
        const emp = asRecord(detail.employee) ?? asRecord(detail.merchant);
        values.push({
          id: stableId("bo_cnt", params.tenantId, ext),
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          documentNumber: asString(detail.code) ?? asString(detail.number),
          status: asString(detail.status) ?? asString(detail.state),
          ...store,
          note:
            asString(detail.comment) ??
            asString(detail.notes) ??
            asString(detail.note),
          documentDate:
            asDate(detail.date) ??
            asDate(detail.createdAt) ??
            asDate(detail.created),
          reconciledAt: asDate(detail.reconciled),
          countType: asString(detail.type) ?? asString(detail.countType),
          employeeExternalId:
            pickExternalId(detail, "employeeId", "merchantId") ??
            (emp ? pickExternalId(emp, "id") : null),
          employeeName:
            asString(detail.employeeName) ??
            (emp ? asString(emp.name) : null),
          lines: lineArray(detail),
          raw: detail,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      for (const batch of chunk(values, 50)) {
        if (!batch.length) continue;
        await db
          .insert(mirroredBoInventoryCounts)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              mirroredBoInventoryCounts.tenantId,
              mirroredBoInventoryCounts.externalId,
            ],
            set: {
              documentNumber: sql`excluded.document_number`,
              status: sql`excluded.status`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              note: sql`excluded.note`,
              documentDate: sql`excluded.document_date`,
              reconciledAt: sql`excluded.reconciled_at`,
              countType: sql`excluded.count_type`,
              employeeExternalId: sql`excluded.employee_external_id`,
              employeeName: sql`excluded.employee_name`,
              lines: sql`excluded.lines`,
              raw: sql`excluded.raw`,
              connectionId: sql`excluded.connection_id`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
        stats.inventory_counts += batch.length;
      }
      await emit({
        resource: "inventory_counts",
        phase: "done",
        upserted: stats.inventory_counts,
        message: `Recuentos: ${stats.inventory_counts}`,
      });
    }

    if (resources.includes("timecards")) {
      await emit({
        resource: "timecards",
        phase: "start",
        message: "Descargando ponches (timecards)…",
      });
      const list = await listTimecards();
      const values = [];
      for (const row of list.rows) {
        const ext = pickExternalId(row, "id", "timecardId", "uuid");
        if (!ext) continue;
        let detail: BoJson = { ...row };
        if (enrich) {
          try {
            const d = await getTimecardById(ext);
            // Live shape: { result, id, merchantName, merchantId, outletName,
            // outletId, clockIn, clockOut, historyEvents: [...] }
            // Sample dumps sometimes strip to the historyEvents array only.
            const body = asRecord(d.json);
            if (body) {
              const history = asArray(body.historyEvents)
                .map((x) => asRecord(x))
                .filter((x): x is BoJson => Boolean(x));
              const first = history[0];
              detail = {
                ...detail,
                ...body,
                historyEvents: history,
                eventType:
                  asString(body.eventType) ??
                  (first ? asString(first.eventType) : null),
                editDate:
                  body.editDate ??
                  (first ? first.editDate : detail.editDate),
              };
            } else {
              const events = linesFromDetailJson(d.json);
              const first = events[0];
              if (first) {
                detail = {
                  ...detail,
                  historyEvents: events,
                  eventType: asString(first.eventType),
                  editDate: first.editDate ?? detail.editDate,
                  clockIn: detail.clockIn ?? first.clockIn,
                  clockOut: detail.clockOut ?? first.clockOut,
                };
              }
            }
          } catch {
            /* keep list */
          }
        }
        const emp = asRecord(detail.employee) ?? asRecord(detail.merchant);
        const store = storeFields(detail);
        values.push({
          id: stableId("bo_tc", params.tenantId, ext, "timecard"),
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          kind: "timecard" as const,
          employeeExternalId:
            pickExternalId(detail, "employeeId", "merchantId") ??
            (emp ? pickExternalId(emp, "id") : null) ??
            (detail.merchantId != null ? String(detail.merchantId) : null),
          employeeName:
            asString(detail.employeeName) ??
            asString(detail.merchantName) ??
            (emp ? asString(emp.name) : null),
          storeExternalId:
            store.storeExternalId ??
            (detail.outletId != null ? String(detail.outletId) : null),
          storeName: store.storeName ?? asString(detail.outletName),
          clockInAt:
            asDate(detail.clockIn) ??
            asDate(detail.start) ??
            asDate(detail.startDate) ??
            asDate(detail.from),
          clockOutAt:
            asDate(detail.clockOut) ??
            asDate(detail.end) ??
            asDate(detail.endDate) ??
            asDate(detail.to),
          durationHours: hoursFromBoDuration(detail),
          eventType: asString(detail.eventType),
          isOpened: asBool(detail.isOpened),
          isOutsideOfRange: asBool(detail.isOutsideOfRange),
          editedAt: asDate(detail.editDate) ?? asDate(detail.editedAt),
          note: asString(detail.comment) ?? asString(detail.notes),
          raw: detail,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
      }
      for (const batch of chunk(values, 50)) {
        if (!batch.length) continue;
        await db
          .insert(mirroredBoTimecards)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              mirroredBoTimecards.tenantId,
              mirroredBoTimecards.externalId,
              mirroredBoTimecards.kind,
            ],
            set: {
              employeeExternalId: sql`excluded.employee_external_id`,
              employeeName: sql`excluded.employee_name`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              clockInAt: sql`excluded.clock_in_at`,
              clockOutAt: sql`excluded.clock_out_at`,
              durationHours: sql`excluded.duration_hours`,
              eventType: sql`excluded.event_type`,
              isOpened: sql`excluded.is_opened`,
              isOutsideOfRange: sql`excluded.is_outside_of_range`,
              editedAt: sql`excluded.edited_at`,
              note: sql`excluded.note`,
              raw: sql`excluded.raw`,
              connectionId: sql`excluded.connection_id`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
        stats.timecards += batch.length;
      }
      await emit({
        resource: "timecards",
        phase: "done",
        upserted: stats.timecards,
        message: `Ponches: ${stats.timecards}`,
      });
    }

    if (resources.includes("timeclock")) {
      await emit({
        resource: "timeclock",
        phase: "start",
        message: "Descargando horas (timeclock)…",
      });
      const list = await listTimeclockReport();
      const values = list.rows
        .map((row, idx) => {
          const ext =
            pickExternalId(row, "id", "employeeId", "merchantId", "uuid") ??
            `row_${idx}_${asString(row.name) ?? "x"}`;
          const emp = asRecord(row.employee) ?? asRecord(row.merchant);
          const store = storeFields(row);
          return {
            id: stableId("bo_tcl", params.tenantId, ext, "timeclock_row"),
            tenantId: params.tenantId,
            connectionId: params.connectionId,
            externalId: ext,
            kind: "timeclock_row" as const,
            employeeExternalId:
              pickExternalId(row, "employeeId", "merchantId") ??
              (emp ? pickExternalId(emp, "id") : null),
            employeeName:
              asString(row.employeeName) ??
              asString(row.name) ??
              (emp ? asString(emp.name) : null),
            ...store,
            clockInAt: asDate(row.startDate) ?? asDate(row.from),
            clockOutAt: asDate(row.endDate) ?? asDate(row.to),
            durationHours: hoursFromBoDuration(row),
            eventType: asString(row.eventType),
            isOpened: asBool(row.isOpened),
            isOutsideOfRange: asBool(row.isOutsideOfRange),
            editedAt: asDate(row.editDate) ?? asDate(row.editedAt),
            note: asString(row.comment) ?? asString(row.notes),
            raw: row,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
        })
        .filter(Boolean);
      for (const batch of chunk(values, 50)) {
        if (!batch.length) continue;
        await db
          .insert(mirroredBoTimecards)
          .values(batch)
          .onConflictDoUpdate({
            target: [
              mirroredBoTimecards.tenantId,
              mirroredBoTimecards.externalId,
              mirroredBoTimecards.kind,
            ],
            set: {
              employeeExternalId: sql`excluded.employee_external_id`,
              employeeName: sql`excluded.employee_name`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              clockInAt: sql`excluded.clock_in_at`,
              clockOutAt: sql`excluded.clock_out_at`,
              durationHours: sql`excluded.duration_hours`,
              eventType: sql`excluded.event_type`,
              isOpened: sql`excluded.is_opened`,
              isOutsideOfRange: sql`excluded.is_outside_of_range`,
              editedAt: sql`excluded.edited_at`,
              note: sql`excluded.note`,
              raw: sql`excluded.raw`,
              connectionId: sql`excluded.connection_id`,
              updatedAt: sql`excluded.updated_at`,
            },
          });
        stats.timeclock += batch.length;
      }
      await emit({
        resource: "timeclock",
        phase: "done",
        upserted: stats.timeclock,
        message: `Horas (timeclock): ${stats.timeclock}`,
      });
    }

    const message = `Back Office OK: PO ${stats.purchase_orders}, ajustes ${stats.stock_adjustments}, recuentos ${stats.inventory_counts}, ponches ${stats.timecards}, horas ${stats.timeclock}`;
    await db
      .update(syncRuns)
      .set({ status: "ok", finishedAt: new Date(), stats, error: null })
      .where(eq(syncRuns.id, runId));
    await emit({ resource: "all", phase: "done", message });
    return { ok: true, message, stats };
  } catch (err) {
    const message = err instanceof Error ? err.message : "error Back Office";
    await db
      .update(syncRuns)
      .set({ status: "error", finishedAt: new Date(), stats, error: message })
      .where(eq(syncRuns.id, runId));
    await emit({ resource: "all", phase: "error", message });
    return { ok: false, message, stats };
  }
}
