import {
  boolean,
  index,
  integer,
  numeric,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { tenants } from "./tenancy";
import { user } from "./auth";

/**
 * Solo Local — recurring expense templates (never Loyverse).
 * Real paid rows live on `expenses` and link via expenses.recurring_id.
 */
export const recurringExpenses = pgTable(
  "gastos_recurrentes",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    category: text("category").notNull().default("general"),
    concept: text("concept").notNull(),
    description: text("description"),
    payee: text("payee"),
    paymentMethod: text("payment_method").notNull().default("efectivo"),
    /** Monetary units (same scale as expenses.amount). */
    amount: numeric("amount", { precision: 18, scale: 4 }).notNull(),
    /** diario | semanal | quincenal | mensual | anual */
    frequency: text("frequency").notNull().default("mensual"),
    /** Repeat every N periods (default 1). */
    interval: integer("interval").notNull().default(1),
    /**
     * Monthly/yearly: day of month 1–31 (clamped).
     * Weekly: weekday 0–6 (Sunday=0).
     */
    executionDay: integer("execution_day"),
    startDate: timestamp("start_date", { withTimezone: true }).notNull(),
    endDate: timestamp("end_date", { withTimezone: true }),
    active: boolean("active").notNull().default(true),
    lastGeneratedAt: timestamp("last_generated_at", { withTimezone: true }),
    notes: text("notes"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("gastos_recurrentes_tenant_active_idx").on(t.tenantId, t.active),
    index("gastos_recurrentes_tenant_deleted_idx").on(t.tenantId, t.deletedAt),
  ],
);
