import {
  index,
  numeric,
  pgTable,
  text,
  timestamp,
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
  ],
);
