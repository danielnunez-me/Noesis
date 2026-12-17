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
      // Some BO list payloads put the store name in a bare string field.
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
            const body = asRecord(d.json);
            const nested =
              asRecord(body?.order) ??
              asRecord(body?.purchaseOrder) ??
              asRecord(body?.data) ??
              body;
            if (nested) detail = { ...row, ...nested };
          } catch {
            /* keep list row */
          }
        }
        const store = storeFields(detail);
        const supplier =
          asRecord(detail.supplier) ?? asRecord(detail.provider);
        values.push({
          id: stableId("bo_po", params.tenantId, ext),
          tenantId: params.tenantId,
          connectionId: params.connectionId,
          externalId: ext,
          status: asString(detail.status) ?? asString(detail.state),
          ...store,
          note: asString(detail.notes) ?? asString(detail.note),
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
          totalAmount:
            numStr(detail.total) ??
            numStr(detail.totalAmount) ??
            numStr(detail.amount) ??
            numStr(detail.sum),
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
              status: sql`excluded.status`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              note: sql`excluded.note`,
              documentDate: sql`excluded.document_date`,
              supplierExternalId: sql`excluded.supplier_external_id`,
              supplierName: sql`excluded.supplier_name`,
              expectedAt: sql`excluded.expected_at`,
              totalAmount: sql`excluded.total_amount`,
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
        let detail = row;
        if (enrich) {
          try {
            const d = await getStockAdjustmentDetail(ext);
            const body = asRecord(d.json);
            const nested =
              asRecord(body?.order) ??
              asRecord(body?.adjustment) ??
              asRecord(body?.data) ??
              body;
            if (nested) detail = { ...row, ...nested };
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
          status: asString(detail.status) ?? asString(detail.state),
          ...store,
          note: asString(detail.comment) ?? asString(detail.notes),
          documentDate:
            asDate(detail.date) ??
            asDate(detail.createdAt) ??
            asDate(detail.created),
          reason: asString(detail.reason) ?? asString(detail.reasonName),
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
              status: sql`excluded.status`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              note: sql`excluded.note`,
              documentDate: sql`excluded.document_date`,
              reason: sql`excluded.reason`,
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
        let detail = row;
        if (enrich) {
          try {
            const d = await getInventoryCountDetail(ext);
            const body = asRecord(d.json);
            const nested =
              asRecord(body?.order) ??
              asRecord(body?.count) ??
              asRecord(body?.data) ??
              body;
            if (nested) detail = { ...row, ...nested };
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
          status: asString(detail.status) ?? asString(detail.state),
          ...store,
          note: asString(detail.notes) ?? asString(detail.note),
          documentDate:
            asDate(detail.date) ??
            asDate(detail.createdAt) ??
            asDate(detail.created),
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
              status: sql`excluded.status`,
              storeExternalId: sql`excluded.store_external_id`,
              storeName: sql`excluded.store_name`,
              note: sql`excluded.note`,
              documentDate: sql`excluded.document_date`,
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
      const values = list.rows
        .map((row) => {
          const ext = pickExternalId(row, "id", "timecardId", "uuid");
          if (!ext) return null;
          const emp = asRecord(row.employee) ?? asRecord(row.merchant);
          const store = storeFields(row);
          return {
            id: stableId("bo_tc", params.tenantId, ext, "timecard"),
            tenantId: params.tenantId,
            connectionId: params.connectionId,
            externalId: ext,
            kind: "timecard" as const,
            employeeExternalId:
              pickExternalId(row, "employeeId", "merchantId") ??
              (emp ? pickExternalId(emp, "id") : null),
            employeeName:
              asString(row.employeeName) ??
              asString(row.merchantName) ??
              (emp ? asString(emp.name) : null),
            ...store,
            clockInAt:
              asDate(row.clockIn) ??
              asDate(row.start) ??
              asDate(row.startDate) ??
              asDate(row.from),
            clockOutAt:
              asDate(row.clockOut) ??
              asDate(row.end) ??
              asDate(row.endDate) ??
              asDate(row.to),
            durationHours:
              numStr(row.hours) ??
              numStr(row.duration) ??
              numStr(row.totalHours),
            note: asString(row.comment) ?? asString(row.notes),
            raw: row,
            createdAt: new Date(),
            updatedAt: new Date(),
          };
        })
        .filter(Boolean) as Array<{
        id: string;
        tenantId: string;
        connectionId: string;
        externalId: string;
        kind: "timecard";
        employeeExternalId: string | null;
        employeeName: string | null;
        storeExternalId: string | null;
        storeName: string | null;
        clockInAt: Date | null;
        clockOutAt: Date | null;
        durationHours: string | null;
        note: string | null;
        raw: BoJson;
        createdAt: Date;
        updatedAt: Date;
      }>;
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
            durationHours:
              numStr(row.hours) ??
              numStr(row.totalHours) ??
              numStr(row.duration),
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
