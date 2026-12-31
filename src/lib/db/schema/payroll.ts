import { sql } from "drizzle-orm";
import {
  date,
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
 * Solo Local — Nómina (payroll runs linked to mirrored employees; never Loyverse).
 */
export const payrollRuns = pgTable(
  "payroll_runs",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Loyverse / mirror employee external id. */
    employeeExternalId: text("employee_external_id").notNull(),
    /** Display name snapshot at save time. */
    employeeName: text("employee_name").notNull(),
    periodStart: timestamp("period_start", { withTimezone: true }).notNull(),
    periodEnd: timestamp("period_end", { withTimezone: true }).notNull(),
    /** Monetary units (not cents). */
    baseSalary: numeric("base_salary", { precision: 18, scale: 4 })
      .notNull()
      .default("0"),
    overtimePay: numeric("overtime_pay", { precision: 18, scale: 4 })
      .notNull()
      .default("0"),
    commissions: numeric("commissions", { precision: 18, scale: 4 })
      .notNull()
      .default("0"),
    bonuses: numeric("bonuses", { precision: 18, scale: 4 })
      .notNull()
      .default("0"),
    deductions: numeric("deductions", { precision: 18, scale: 4 })
      .notNull()
      .default("0"),
    /** Computed: base + overtime + commissions + bonuses − deductions. */
    netTotal: numeric("net_total", { precision: 18, scale: 4 })
      .notNull()
      .default("0"),
    paymentMethod: text("payment_method").notNull().default("transferencia"),
    paidAt: timestamp("paid_at", { withTimezone: true }),
    /** pendiente | pagado */
    status: text("status").notNull().default("pendiente"),
    notes: text("notes"),
    /**
     * Generated payment identity: nomina_fija | gastos_personal, the source
     * row id and the scheduled day. Null on manually entered payments.
     */
    sourceKind: text("source_kind"),
    sourceId: text("source_id"),
    occurrenceDate: date("occurrence_date"),
    /** Concept snapshot for generated staff-expense payments. */
    concept: text("concept"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("payroll_runs_tenant_period_idx").on(
      t.tenantId,
      t.periodStart,
      t.periodEnd,
    ),
    index("payroll_runs_tenant_employee_idx").on(
      t.tenantId,
      t.employeeExternalId,
    ),
    index("payroll_runs_tenant_status_idx").on(t.tenantId, t.status),
    index("payroll_runs_tenant_deleted_idx").on(t.tenantId, t.deletedAt),
    index("payroll_runs_tenant_source_idx").on(
      t.tenantId,
      t.sourceKind,
      t.sourceId,
    ),
    // Includes soft-deleted rows so a deleted generated payment stays deleted.
    uniqueIndex("payroll_runs_generated_occurrence_uidx")
      .on(t.tenantId, t.sourceKind, t.sourceId, t.occurrenceDate)
      .where(sql`${t.sourceId} is not null`),
  ],
);

/**
 * Solo Local — Nómina Fija (recurring salary per employee; never Loyverse).
 * Occurrences on or before today become paid payroll_runs rows.
 */
export const fixedPayroll = pgTable(
  "fixed_payroll",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    employeeExternalId: text("employee_external_id").notNull(),
    employeeName: text("employee_name").notNull(),
    baseSalary: numeric("base_salary", { precision: 18, scale: 4 }).notNull(),
    /** diario | semanal | quincenal | mensual */
    frequency: text("frequency").notNull().default("mensual"),
    paymentMethod: text("payment_method").notNull().default("transferencia"),
    /** activo | inactivo */
    status: text("status").notNull().default("activo"),
    /** Schedule anchor; kept equal to the first payment date. */
    anchorDate: timestamp("anchor_date", { withTimezone: true }).notNull(),
    /** First scheduled payment. Occurrences and the next payment start here. */
    firstPaymentDate: timestamp("first_payment_date", {
      withTimezone: true,
    }).notNull(),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("fixed_payroll_tenant_employee_idx").on(
      t.tenantId,
      t.employeeExternalId,
    ),
    index("fixed_payroll_tenant_status_idx").on(t.tenantId, t.status),
    index("fixed_payroll_tenant_deleted_idx").on(t.tenantId, t.deletedAt),
  ],
);

/**
 * Solo Local — Gastos de Personal (insurance, meals, transport, benefits).
 * A null employee means the expense applies to staff in general.
 */
export const staffExpenses = pgTable(
  "staff_expenses",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    employeeExternalId: text("employee_external_id"),
    employeeName: text("employee_name"),
    category: text("category").notNull().default("otros"),
    concept: text("concept").notNull(),
    amount: numeric("amount", { precision: 18, scale: 4 }).notNull(),
    /** unico | diario | semanal | quincenal | mensual | anual */
    frequency: text("frequency").notNull().default("unico"),
    paymentMethod: text("payment_method").notNull().default("transferencia"),
    /** Expense date when unico; schedule anchor otherwise. */
    expenseDate: timestamp("expense_date", { withTimezone: true }).notNull(),
    /** unico: pendiente | pagado. Recurring: activo | inactivo. */
    status: text("status").notNull().default("pendiente"),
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
    index("staff_expenses_tenant_employee_idx").on(
      t.tenantId,
      t.employeeExternalId,
    ),
    index("staff_expenses_tenant_date_idx").on(t.tenantId, t.expenseDate),
    index("staff_expenses_tenant_status_idx").on(t.tenantId, t.status),
    index("staff_expenses_tenant_deleted_idx").on(t.tenantId, t.deletedAt),
  ],
);
