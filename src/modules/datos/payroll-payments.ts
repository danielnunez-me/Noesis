/**
 * Turn Nómina Fija and Gastos de Personal schedules into paid payroll_runs.
 *
 * Only occurrences on or before today (America/Caracas) are written, each as
 * estado pagado with the source amount, payment method and scheduled date.
 * Future occurrences are never stored. The partial unique index on
 * (tenant, source kind, source id, occurrence date) makes the insert safe
 * across reloads and concurrent requests, and it counts soft-deleted rows,
 * so a deleted generated payment is not created again.
 */
import { randomUUID } from "node:crypto";
import { and, eq, isNotNull, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { fixedPayroll, payrollRuns, staffExpenses } from "@/lib/db/schema";
import { businessToday, GENERAL_STAFF_LABEL } from "@/modules/datos/payroll-plan";
import {
  occurrencesInRange,
  ymdFromUnknown,
} from "@/modules/datos/recurring-occurrences";

export const GENERAL_PAYROLL_EMPLOYEE_ID = "general";

type SourceKind = "nomina_fija" | "gastos_personal";

type Draft = {
  sourceKind: SourceKind;
  sourceId: string;
  occurrenceDate: string;
  employeeExternalId: string;
  employeeName: string;
  concept: string;
  amount: string;
  paymentMethod: string;
};

const noon = (ymd: string) => new Date(`${ymd}T12:00:00.000Z`);

function dueDays(frequency: string, anchor: unknown, today: string): string[] {
  const start = ymdFromUnknown(anchor);
  if (!start || start > today) return [];
  return occurrencesInRange({ frequency, startDate: start }, start, today);
}

function methodOf(value: string | null | undefined): string {
  const v = (value ?? "").trim();
  return v || "transferencia";
}

/** Insert every occurred payment that is still missing. Idempotent. */
export async function generatePayrollPayments(
  tenantId: string,
  today: string = businessToday(),
): Promise<number> {
  const db = getDb();
  const [fixed, staff, existing] = await Promise.all([
    db
      .select()
      .from(fixedPayroll)
      .where(
        and(
          eq(fixedPayroll.tenantId, tenantId),
          eq(fixedPayroll.status, "activo"),
          isNull(fixedPayroll.deletedAt),
        ),
      ),
    db
      .select()
      .from(staffExpenses)
      .where(
        and(eq(staffExpenses.tenantId, tenantId), isNull(staffExpenses.deletedAt)),
      ),
    db
      .select({
        sourceKind: payrollRuns.sourceKind,
        sourceId: payrollRuns.sourceId,
        occurrenceDate: payrollRuns.occurrenceDate,
      })
      .from(payrollRuns)
      .where(
        and(eq(payrollRuns.tenantId, tenantId), isNotNull(payrollRuns.sourceId)),
      ),
  ]);

  // Soft-deleted generated rows are included on purpose.
  const present = new Set(
    existing.map((r) => `${r.sourceKind}|${r.sourceId}|${r.occurrenceDate}`),
  );

  const drafts: Draft[] = [];
  const add = (draft: Draft) => {
    const key = `${draft.sourceKind}|${draft.sourceId}|${draft.occurrenceDate}`;
    if (present.has(key)) return;
    present.add(key);
    drafts.push(draft);
  };

  for (const row of fixed) {
    for (const day of dueDays(
      row.frequency,
      row.firstPaymentDate ?? row.anchorDate,
      today,
    )) {
      add({
        sourceKind: "nomina_fija",
        sourceId: row.id,
        occurrenceDate: day,
        employeeExternalId: row.employeeExternalId,
        employeeName: row.employeeName,
        concept: "Nómina fija",
        amount: row.baseSalary,
        paymentMethod: methodOf(row.paymentMethod),
      });
    }
  }

  for (const row of staff) {
    const days =
      row.frequency === "unico"
        ? row.status === "pagado"
          ? [ymdFromUnknown(row.expenseDate)].filter(
              (d): d is string => Boolean(d) && d! <= today,
            )
          : []
        : row.status === "activo"
          ? dueDays(row.frequency, row.expenseDate, today)
          : [];
    for (const day of days) {
      add({
        sourceKind: "gastos_personal",
        sourceId: row.id,
        occurrenceDate: day,
        employeeExternalId:
          row.employeeExternalId ?? GENERAL_PAYROLL_EMPLOYEE_ID,
        employeeName: row.employeeExternalId
          ? (row.employeeName ?? row.employeeExternalId)
          : GENERAL_STAFF_LABEL,
        concept: row.concept,
        amount: row.amount,
        paymentMethod: methodOf(row.paymentMethod),
      });
    }
  }

  if (!drafts.length) return 0;

  const now = new Date();
  const inserted = await db
    .insert(payrollRuns)
    .values(
      drafts.map((d) => ({
        id: randomUUID(),
        tenantId,
        employeeExternalId: d.employeeExternalId,
        employeeName: d.employeeName,
        periodStart: noon(d.occurrenceDate),
        periodEnd: noon(d.occurrenceDate),
        baseSalary: d.sourceKind === "nomina_fija" ? d.amount : "0",
        bonuses: d.sourceKind === "gastos_personal" ? d.amount : "0",
        netTotal: d.amount,
        paymentMethod: d.paymentMethod,
        paidAt: noon(d.occurrenceDate),
        status: "pagado",
        notes: d.concept,
        sourceKind: d.sourceKind,
        sourceId: d.sourceId,
        occurrenceDate: d.occurrenceDate,
        concept: d.concept,
        createdAt: now,
        updatedAt: now,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: payrollRuns.id });
  return inserted.length;
}
