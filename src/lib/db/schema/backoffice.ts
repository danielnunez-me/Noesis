import {
  boolean,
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
 * Undocumented — store raw payloads; columns are projections from list+detail.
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
    documentNumber: text("document_number"),
    supplierExternalId: text("supplier_external_id"),
    supplierName: text("supplier_name"),
    expectedAt: timestamp("expected_at", { withTimezone: true }),
    completedAt: timestamp("completed_at", { withTimezone: true }),
    totalAmount: numeric("total_amount", { precision: 18, scale: 4 }),
    receivedTotal: numeric("received_total", { precision: 18, scale: 4 }),
    receivedCurrent: numeric("received_current", { precision: 18, scale: 4 }),
    amountItems: numeric("amount_items", { precision: 18, scale: 4 }),
    amountLandedCost: numeric("amount_landed_cost", { precision: 18, scale: 4 }),
    expired: boolean("expired"),
    storeAddress: text("store_address"),
    storePhone: text("store_phone"),
    merchantName: text("merchant_name"),
    merchantEmail: text("merchant_email"),
    landedCosts: jsonb("landed_costs")
      .$type<Array<Record<string, unknown>>>()
      .default([]),
  },
  (t) => [
    uniqueIndex("mirrored_bo_po_tenant_ext_uidx").on(t.tenantId, t.externalId),
  ],
);

export const mirroredBoStockAdjustments = pgTable(
  "mirrored_bo_stock_adjustments",
  {
    ...boDocColumns(),
    documentNumber: text("document_number"),
    reason: text("reason"),
    quantityAdjusted: numeric("quantity_adjusted", { precision: 18, scale: 4 }),
    /** Sum of line qty×cost in monetary units (cents÷100). */
    totalAmount: numeric("total_amount", { precision: 18, scale: 4 }),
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
    documentNumber: text("document_number"),
    countType: text("count_type"),
    reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
    /** Sum of line costDifference in monetary units (cents÷100). */
    totalAmount: numeric("total_amount", { precision: 18, scale: 4 }),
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
    eventType: text("event_type"),
    isOpened: boolean("is_opened"),
    isOutsideOfRange: boolean("is_outside_of_range"),
    editedAt: timestamp("edited_at", { withTimezone: true }),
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
