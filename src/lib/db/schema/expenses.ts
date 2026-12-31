import { sql } from "drizzle-orm";
import {
  index,
  numeric,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { tenants } from "./tenancy";
import { user } from "./auth";

/**
 * Solo Local — Gastos / Egresos (never synced to Loyverse).
 */
export const expenses = pgTable(
  "expenses",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Expense date (calendar day). */
    expenseDate: timestamp("expense_date", { withTimezone: true }).notNull(),
    category: text("category").notNull().default("general"),
    concept: text("concept").notNull(),
    description: text("description"),
    payee: text("payee"),
    paymentMethod: text("payment_method").notNull().default("efectivo"),
    /** Monetary units (not cents). */
    amount: numeric("amount", { precision: 18, scale: 4 }).notNull(),
    status: text("status").notNull().default("pagado"),
    receiptNumber: text("receipt_number"),
    notes: text("notes"),
    /** Template that produced this row, if materialized from a recurrence. */
    recurringId: text("recurring_id"),
    /** "turno" | "orden_compra" when imported with Extraer gastos. */
    sourceKind: text("source_kind"),
    /** Source document and line; see expense-extraction.ts. */
    sourceId: text("source_id"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("expenses_tenant_date_idx").on(t.tenantId, t.expenseDate),
    index("expenses_tenant_category_idx").on(t.tenantId, t.category),
    index("expenses_tenant_deleted_idx").on(t.tenantId, t.deletedAt),
    index("expenses_tenant_recurring_idx").on(t.tenantId, t.recurringId),
    // Includes soft-deleted rows so a deleted import is not offered again.
    uniqueIndex("expenses_tenant_source_uidx")
      .on(t.tenantId, t.sourceKind, t.sourceId)
      .where(sql`${t.sourceId} is not null`),
  ],
);

/**
 * Solo Local — suggestions left unchecked in Extraer gastos. Similar notes
 * start unchecked; importing a similar one deletes the row.
 */
export const expenseExtractionSkips = pgTable(
  "expense_extraction_skips",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Normalized words of the note; see expense-skips.ts. */
    signature: text("signature").notNull(),
    /** Original note of the skipped source. */
    note: text("note").notNull(),
    sourceKind: text("source_kind").notNull(),
    sourceId: text("source_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("expense_extraction_skips_tenant_signature_uidx").on(
      t.tenantId,
      t.signature,
    ),
  ],
);
