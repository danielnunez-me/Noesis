import {
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { tenants } from "./tenancy";
import { posConnections } from "./pos";

/**
 * Loyverse Back Office mirrors (r.loyverse.com /data/ownercab/*).
 * Undocumented — store raw payloads; columns are best-effort projections.
 */

function boDocColumns() {
  return {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    status: text("status"),
    storeExternalId: text("store_external_id"),
    storeName: text("store_name"),
    note: text("note"),
    documentDate: timestamp("document_date", { withTimezone: true }),
    lines: jsonb("lines").$type<Array<Record<string, unknown>>>().default([]),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  };
}

export const mirroredBoPurchaseOrders = pgTable(
  "mirrored_bo_purchase_orders",
  {
    ...boDocColumns(),
    supplierExternalId: text("supplier_external_id"),
    supplierName: text("supplier_name"),
    expectedAt: timestamp("expected_at", { withTimezone: true }),
    totalAmount: numeric("total_amount", { precision: 18, scale: 4 }),
  },
  (t) => [
    uniqueIndex("mirrored_bo_po_tenant_ext_uidx").on(t.tenantId, t.externalId),
  ],
);

export const mirroredBoStockAdjustments = pgTable(
  "mirrored_bo_stock_adjustments",
  {
    ...boDocColumns(),
    reason: text("reason"),
    employeeExternalId: text("employee_external_id"),
    employeeName: text("employee_name"),
  },
  (t) => [
    uniqueIndex("mirrored_bo_adj_tenant_ext_uidx").on(t.tenantId, t.externalId),
  ],
);

export const mirroredBoInventoryCounts = pgTable(
  "mirrored_bo_inventory_counts",
  {
    ...boDocColumns(),
    countType: text("count_type"),
    employeeExternalId: text("employee_external_id"),
    employeeName: text("employee_name"),
  },
  (t) => [
    uniqueIndex("mirrored_bo_count_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);

export const mirroredBoTimecards = pgTable(
  "mirrored_bo_timecards",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    /** timecard | timeclock_row */
    kind: text("kind").notNull().default("timecard"),
    employeeExternalId: text("employee_external_id"),
    employeeName: text("employee_name"),
    storeExternalId: text("store_external_id"),
    storeName: text("store_name"),
    clockInAt: timestamp("clock_in_at", { withTimezone: true }),
    clockOutAt: timestamp("clock_out_at", { withTimezone: true }),
    durationHours: numeric("duration_hours", { precision: 18, scale: 4 }),
    note: text("note"),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_bo_timecard_tenant_ext_kind_uidx").on(
      t.tenantId,
      t.externalId,
      t.kind,
    ),
  ],
);
