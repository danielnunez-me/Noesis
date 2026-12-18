import {
  integer,
  jsonb,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  boolean,
} from "drizzle-orm/pg-core";
import { tenants } from "./tenancy";
import { posConnections } from "./pos";

/**
 * Loyverse Postgres mirrors — official API resources only.
 * Chat tools read these tables; never call Loyverse in the hot path.
 */

/** Official GET/POST /receipts (+ refund). Datos UI is read-only detail. */
export const mirroredReceipts = pgTable(
  "mirrored_receipts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    receiptNumber: text("receipt_number"),
    note: text("note"),
    receiptType: text("receipt_type"),
    refundFor: text("refund_for"),
    orderName: text("order_name"),
    storeExternalId: text("store_external_id"),
    customerExternalId: text("customer_external_id"),
    employeeExternalId: text("employee_external_id"),
    posDeviceExternalId: text("pos_device_external_id"),
    source: text("source"),
    diningOption: text("dining_option"),
    totalMoney: numeric("total_money", { precision: 18, scale: 4 }),
    totalTax: numeric("total_tax", { precision: 18, scale: 4 }),
    totalDiscount: numeric("total_discount", { precision: 18, scale: 4 }),
    tip: numeric("tip", { precision: 18, scale: 4 }),
    surcharge: numeric("surcharge", { precision: 18, scale: 4 }),
    pointsEarned: numeric("points_earned", { precision: 18, scale: 4 }),
    pointsDeducted: numeric("points_deducted", { precision: 18, scale: 4 }),
    pointsBalance: numeric("points_balance", { precision: 18, scale: 4 }),
    receiptDate: timestamp("receipt_date", { withTimezone: true }),
    cancelledAt: timestamp("cancelled_at", { withTimezone: true }),
    payments: jsonb("payments")
      .$type<Array<Record<string, unknown>>>()
      .default([]),
    totalDiscounts: jsonb("total_discounts")
      .$type<Array<Record<string, unknown>>>()
      .default([]),
    totalTaxes: jsonb("total_taxes")
      .$type<Array<Record<string, unknown>>>()
      .default([]),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_receipts_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);

export const mirroredReceiptLines = pgTable("mirrored_receipt_lines", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  receiptId: text("receipt_id")
    .notNull()
    .references(() => mirroredReceipts.id, { onDelete: "cascade" }),
  externalItemId: text("external_item_id"),
  externalVariantId: text("external_variant_id"),
  sku: text("sku"),
  name: text("name"),
  quantity: numeric("quantity", { precision: 18, scale: 4 }),
  price: numeric("price", { precision: 18, scale: 4 }),
  raw: jsonb("raw").$type<Record<string, unknown>>(),
});

export const mirroredCategories = pgTable(
  "mirrored_categories",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name"),
    color: text("color"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_categories_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);

export const mirroredItems = pgTable(
  "mirrored_items",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name"),
    description: text("description"),
    categoryExternalId: text("category_external_id"),
    trackStock: boolean("track_stock"),
    /** Promoted from sole default Loyverse variant (not a real sub-SKU). */
    sku: text("sku"),
    barcode: text("barcode"),
    price: numeric("price", { precision: 18, scale: 4 }),
    cost: numeric("cost", { precision: 18, scale: 4 }),
    option1Name: text("option1_name"),
    option2Name: text("option2_name"),
    option3Name: text("option3_name"),
    taxExternalIds: jsonb("tax_external_ids").$type<string[]>(),
    modifierExternalIds: jsonb("modifier_external_ids").$type<string[]>(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_items_tenant_ext_uidx").on(t.tenantId, t.externalId),
  ],
);

export const mirroredVariants = pgTable(
  "mirrored_variants",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    itemExternalId: text("item_external_id"),
    /** Display name: option values joined, else SKU / item name. */
    name: text("name"),
    sku: text("sku"),
    barcode: text("barcode"),
    price: numeric("price", { precision: 18, scale: 4 }),
    cost: numeric("cost", { precision: 18, scale: 4 }),
    option1Value: text("option1_value"),
    option2Value: text("option2_value"),
    option3Value: text("option3_value"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_variants_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);

export const mirroredInventoryLevels = pgTable(
  "mirrored_inventory_levels",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    variantExternalId: text("variant_external_id").notNull(),
    storeExternalId: text("store_external_id").notNull(),
    inStock: integer("in_stock"),
    updatedAtExternal: timestamp("updated_at_external", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_inventory_tenant_variant_store_uidx").on(
      t.tenantId,
      t.variantExternalId,
      t.storeExternalId,
    ),
  ],
);

export const mirroredEmployees = pgTable(
  "mirrored_employees",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name"),
    email: text("email"),
    phoneNumber: text("phone_number"),
    isOwner: boolean("is_owner"),
    /** Local-only Noesis field — never written to Loyverse. */
    role: text("role"),
    storeExternalIds: jsonb("store_external_ids").$type<string[]>().default([]),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_employees_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);

export const mirroredCustomers = pgTable(
  "mirrored_customers",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name"),
    email: text("email"),
    phoneNumber: text("phone_number"),
    address: text("address"),
    city: text("city"),
    region: text("region"),
    postalCode: text("postal_code"),
    countryCode: text("country_code"),
    customerCode: text("customer_code"),
    note: text("note"),
    firstVisit: timestamp("first_visit", { withTimezone: true }),
    lastVisit: timestamp("last_visit", { withTimezone: true }),
    totalVisits: integer("total_visits"),
    totalSpent: numeric("total_spent", { precision: 18, scale: 4 }),
    totalPoints: numeric("total_points", { precision: 18, scale: 4 }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    permanentDeletionAt: timestamp("permanent_deletion_at", {
      withTimezone: true,
    }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_customers_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);

export const mirroredSuppliers = pgTable(
  "mirrored_suppliers",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name"),
    contact: text("contact"),
    email: text("email"),
    phoneNumber: text("phone_number"),
    website: text("website"),
    address1: text("address_1"),
    address2: text("address_2"),
    city: text("city"),
    region: text("region"),
    postalCode: text("postal_code"),
    countryCode: text("country_code"),
    note: text("note"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_suppliers_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);

export const mirroredPaymentTypes = pgTable(
  "mirrored_payment_types",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name"),
    type: text("type"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_payment_types_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);

export const mirroredTaxes = pgTable(
  "mirrored_taxes",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name"),
    type: text("type"),
    rate: numeric("rate", { precision: 10, scale: 4 }),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_taxes_tenant_ext_uidx").on(t.tenantId, t.externalId),
  ],
);

/** Official GET /shifts (read-only; no POST/DELETE in Loyverse OpenAPI). */
export const mirroredShifts = pgTable(
  "mirrored_shifts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    storeExternalId: text("store_external_id"),
    posDeviceExternalId: text("pos_device_external_id"),
    /** @deprecated prefer openedByEmployeeExternalId (legacy column). */
    employeeExternalId: text("employee_external_id"),
    openedByEmployeeExternalId: text("opened_by_employee_external_id"),
    closedByEmployeeExternalId: text("closed_by_employee_external_id"),
    openedAt: timestamp("opened_at", { withTimezone: true }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    startingCash: numeric("starting_cash", { precision: 18, scale: 4 }),
    cashPayments: numeric("cash_payments", { precision: 18, scale: 4 }),
    cashRefunds: numeric("cash_refunds", { precision: 18, scale: 4 }),
    paidIn: numeric("paid_in", { precision: 18, scale: 4 }),
    paidOut: numeric("paid_out", { precision: 18, scale: 4 }),
    expectedCash: numeric("expected_cash", { precision: 18, scale: 4 }),
    actualCash: numeric("actual_cash", { precision: 18, scale: 4 }),
    grossSales: numeric("gross_sales", { precision: 18, scale: 4 }),
    refunds: numeric("refunds", { precision: 18, scale: 4 }),
    discounts: numeric("discounts", { precision: 18, scale: 4 }),
    netSales: numeric("net_sales", { precision: 18, scale: 4 }),
    tip: numeric("tip", { precision: 18, scale: 4 }),
    surcharge: numeric("surcharge", { precision: 18, scale: 4 }),
    /** Official nested arrays kept for detail drawer. */
    taxes: jsonb("taxes").$type<Array<Record<string, unknown>>>().default([]),
    payments: jsonb("payments")
      .$type<Array<Record<string, unknown>>>()
      .default([]),
    cashMovements: jsonb("cash_movements")
      .$type<Array<Record<string, unknown>>>()
      .default([]),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_shifts_tenant_ext_uidx").on(t.tenantId, t.externalId),
  ],
);

/** Official GET/POST /discounts — nested under catalog conceptually. */
export const mirroredDiscounts = pgTable(
  "mirrored_discounts",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name"),
    type: text("type"),
    discountAmount: numeric("discount_amount", { precision: 18, scale: 4 }),
    discountPercent: numeric("discount_percent", { precision: 10, scale: 4 }),
    restrictedAccess: boolean("restricted_access"),
    storeExternalIds: jsonb("store_external_ids").$type<string[]>().default([]),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_discounts_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);

/** Official GET/POST /modifiers (+ nested modifier_options in raw). */
export const mirroredModifiers = pgTable(
  "mirrored_modifiers",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name"),
    position: integer("position"),
    storeExternalIds: jsonb("store_external_ids").$type<string[]>().default([]),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_modifiers_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);

/** Official GET/POST /pos_devices */
export const mirroredPosDevices = pgTable(
  "mirrored_pos_devices",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    externalId: text("external_id").notNull(),
    name: text("name"),
    storeExternalId: text("store_external_id"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_pos_devices_tenant_ext_uidx").on(
      t.tenantId,
      t.externalId,
    ),
  ],
);
