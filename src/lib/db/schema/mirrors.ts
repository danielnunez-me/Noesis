import {
  integer,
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
 * Minimal Loyverse mirror stubs for Phase 1.
 * Only fields needed for scaffold + future sync; expand from official OpenAPI.
 */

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
    storeExternalId: text("store_external_id"),
    totalMoney: numeric("total_money", { precision: 18, scale: 4 }),
    receiptDate: timestamp("receipt_date", { withTimezone: true }),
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
    categoryExternalId: text("category_external_id"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    raw: jsonb("raw").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("mirrored_items_tenant_ext_uidx").on(t.tenantId, t.externalId),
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
