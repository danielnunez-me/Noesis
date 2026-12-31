import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import { getAppSession, sessionHasPermission } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { fixedPayroll, mirroredEmployees, staffExpenses } from "@/lib/db/schema";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import { ymdFromUnknown } from "@/modules/datos/recurring-occurrences";
import {
  FIXED_PAYROLL_FREQUENCIES,
  GENERAL_STAFF_LABEL,
  nextPaymentDate,
  PAYROLL_PAYMENT_METHODS,
  RECURRING_STATUSES,
  STAFF_EXPENSE_CATEGORIES,
  STAFF_EXPENSE_FREQUENCIES,
  staffExpenseStatuses,
} from "@/modules/datos/payroll-plan";

type FixedRow = typeof fixedPayroll.$inferSelect;
type StaffRow = typeof staffExpenses.$inferSelect;

export function fixedNextPayment(r: FixedRow): string | null {
  if (r.deletedAt || r.status !== "activo") return null;
  return nextPaymentDate(r.frequency, r.firstPaymentDate ?? r.anchorDate);
}

export function staffNextPayment(r: StaffRow): string | null {
  if (r.deletedAt || r.frequency === "unico" || r.status !== "activo") {
    return null;
  }
  return nextPaymentDate(r.frequency, r.expenseDate);
}

export function mapFixedPayroll(r: FixedRow) {
  return {
    empleado: r.employeeName,
    salarioBase: r.baseSalary,
    frecuencia: r.frequency,
    metodoPago: r.paymentMethod,
    estado: r.status,
    primerPago: ymdFromUnknown(r.firstPaymentDate ?? r.anchorDate),
    proximoPago: fixedNextPayment(r),
    id: r.id,
    employeeExternalId: r.employeeExternalId,
    fechaBase: ymdFromUnknown(r.firstPaymentDate ?? r.anchorDate),
    deletedAt: r.deletedAt,
    updatedAt: r.updatedAt,
  };
}

export function mapStaffExpense(r: StaffRow) {
  return {
    empleado: r.employeeExternalId
      ? (r.employeeName ?? r.employeeExternalId)
      : GENERAL_STAFF_LABEL,
    concepto: r.concept,
    categoria: r.category,
    monto: r.amount,
    frecuencia: r.frequency,
    metodoPago: r.paymentMethod,
    fecha: ymdFromUnknown(r.expenseDate),
    proximoPago: staffNextPayment(r),
    estado: r.status,
    notas: r.notes ?? "—",
    id: r.id,
    employeeExternalId: r.employeeExternalId,
    deletedAt: r.deletedAt,
    updatedAt: r.updatedAt,
  };
}

export async function loadPayrollPlanRows(opts: {
  resource: "nomina_fija" | "gastos_personal";
  tenantId: string;
  includeDeleted: boolean;
  q: string;
  limit: number;
}) {
  const db = getDb();
  const rows: Record<string, unknown>[] =
    opts.resource === "nomina_fija"
      ? (
          await db
            .select()
            .from(fixedPayroll)
            .where(
              and(
                eq(fixedPayroll.tenantId, opts.tenantId),
                opts.includeDeleted ? undefined : isNull(fixedPayroll.deletedAt),
              ),
            )
            .orderBy(asc(fixedPayroll.employeeName), desc(fixedPayroll.createdAt))
        ).map(mapFixedPayroll)
      : (
          await db
            .select()
            .from(staffExpenses)
            .where(
              and(
                eq(staffExpenses.tenantId, opts.tenantId),
                opts.includeDeleted
                  ? undefined
                  : isNull(staffExpenses.deletedAt),
              ),
            )
            .orderBy(desc(staffExpenses.expenseDate), desc(staffExpenses.createdAt))
        ).map(mapStaffExpense);
  const needle = opts.q.trim().toLowerCase();
  const filtered = needle
    ? rows.filter((r) =>
        [r.empleado, r.concepto, r.categoria, r.estado, r.metodoPago, r.notas]
          .filter(Boolean)
          .join(" ")
          .toLowerCase()
          .includes(needle),
      )
    : rows;
  return filtered.slice(0, opts.limit);
}

class InputError extends Error {
  constructor(
    message: string,
    readonly status = 400,
  ) {
    super(message);
  }
}

function text(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

function amountOf(v: unknown, label: string): string {
  const raw = text(v);
  const n = Number(raw.replace(",", "."));
  if (!raw || !Number.isFinite(n) || n < 0 || n >= 1e13) {
    throw new InputError(`${label} inválido`);
  }
  return String(n);
}

function dayOf(v: unknown, label: string): string {
  const raw = text(v);
  const d = new Date(`${raw}T12:00:00.000Z`);
  if (
    !/^(19|2[0-9])\d{2}-\d{2}-\d{2}$/.test(raw) ||
    Number.isNaN(d.getTime()) ||
    d.toISOString().slice(0, 10) !== raw
  ) {
    throw new InputError(`${label} inválida`);
  }
  return raw;
}

function oneOf(v: unknown, allowed: readonly string[], label: string): string {
  const raw = text(v).toLowerCase();
  if (!allowed.includes(raw)) throw new InputError(`${label} no es válido`);
  return raw;
}

const noon = (ymd: string) => new Date(`${ymd}T12:00:00.000Z`);

async function employeeNameFor(
  tenantId: string,
  externalId: string,
  existing?: { employeeExternalId: string | null; employeeName: string | null },
): Promise<string> {
  const emp = await getDb().query.mirroredEmployees.findFirst({
    where: and(
      eq(mirroredEmployees.tenantId, tenantId),
      eq(mirroredEmployees.externalId, externalId),
    ),
  });
  if (emp) return emp.name?.trim() || externalId;
  // Keep editing older rows whose employee left the mirror.
  if (existing?.employeeExternalId === externalId) {
    return existing.employeeName || externalId;
  }
  throw new InputError("Empleado no encontrado");
}

async function gate() {
  const session = await getAppSession();
  if (!session) throw new InputError("No autenticado", 401);
  if (
    !sessionHasPermission(session, PERMISSIONS.DATA_MANAGE) &&
    !sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE)
  ) {
    throw new InputError("Sin permiso", 403);
  }
  return {
    userId: session.userId,
    tenantId: resolveDataTenantId(session.tenantId),
  };
}

function handler(fn: (req: NextRequest) => Promise<NextResponse>) {
  return async (req: NextRequest) => {
    try {
      return await fn(req);
    } catch (err) {
      if (err instanceof InputError) {
        return NextResponse.json({ error: err.message }, { status: err.status });
      }
      throw err;
    }
  };
}

async function bodyOf(req: NextRequest): Promise<Record<string, unknown>> {
  const body = (await req.json().catch(() => null)) as unknown;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new InputError("JSON inválido");
  }
  return body as Record<string, unknown>;
}

function editable<T extends { deletedAt: Date | null }>(row: T | undefined): T {
  if (!row) throw new InputError("No encontrado", 404);
  if (row.deletedAt) {
    throw new InputError(
      "Registro eliminado (soft-delete). No se puede editar.",
      409,
    );
  }
  return row;
}

function softDelete(table: typeof fixedPayroll | typeof staffExpenses) {
  return handler(async (req) => {
    const { tenantId } = await gate();
    const id = text(req.nextUrl.searchParams.get("id"));
    if (!id) throw new InputError("id requerido");
    const now = new Date();
    const t = table as typeof fixedPayroll;
    const done = await getDb()
      .update(t)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(t.id, id), eq(t.tenantId, tenantId)))
      .returning({ id: t.id });
    if (!done.length) throw new InputError("No encontrado", 404);
    return NextResponse.json({ ok: true, softDeleted: true });
  });
}

export const deleteFixedPayroll = softDelete(fixedPayroll);
export const deleteStaffExpense = softDelete(staffExpenses);

export const saveFixedPayroll = handler(async (req) => {
  const { tenantId, userId } = await gate();
  const body = await bodyOf(req);
  const db = getDb();
  const id = text(body.id);
  const where = and(eq(fixedPayroll.id, id), eq(fixedPayroll.tenantId, tenantId));
  const existing = id
    ? editable(await db.query.fixedPayroll.findFirst({ where }))
    : undefined;

  const employeeExternalId = text(body.employeeExternalId);
  if (!employeeExternalId) throw new InputError("Empleado requerido");
  const frequency = oneOf(body.frequency, FIXED_PAYROLL_FREQUENCIES, "Frecuencia");
  // The first payment starts the schedule. Next payment is derived from it.
  const firstPayment = dayOf(
    body.firstPayment ?? body.primerPago ?? body.fechaPrimerPago,
    "Fecha del primer pago",
  );
  const values = {
    employeeExternalId,
    employeeName: await employeeNameFor(tenantId, employeeExternalId, existing),
    baseSalary: amountOf(body.baseSalary, "Salario base"),
    frequency,
    paymentMethod: oneOf(
      body.paymentMethod,
      PAYROLL_PAYMENT_METHODS.map((m) => m.value),
      "Método de pago",
    ),
    status: oneOf(body.status ?? "activo", RECURRING_STATUSES, "Estado"),
    firstPaymentDate: noon(firstPayment),
    anchorDate: noon(firstPayment),
    updatedAt: new Date(),
  };

  if (existing) {
    await db.update(fixedPayroll).set(values).where(where);
    return NextResponse.json({ ok: true, id, created: false });
  }
  const newId = randomUUID();
  await db
    .insert(fixedPayroll)
    .values({ id: newId, tenantId, createdByUserId: userId, ...values });
  return NextResponse.json({ ok: true, id: newId, created: true });
});

export const saveStaffExpense = handler(async (req) => {
  const { tenantId, userId } = await gate();
  const body = await bodyOf(req);
  const db = getDb();
  const id = text(body.id);
  const where = and(
    eq(staffExpenses.id, id),
    eq(staffExpenses.tenantId, tenantId),
  );
  const existing = id
    ? editable(await db.query.staffExpenses.findFirst({ where }))
    : undefined;

  const employeeExternalId = text(body.employeeExternalId) || null;
  const concept = text(body.concept);
  if (!concept) throw new InputError("Concepto requerido");
  const frequency = oneOf(
    body.frequency ?? "unico",
    STAFF_EXPENSE_FREQUENCIES,
    "Frecuencia",
  );
  const statuses = staffExpenseStatuses(frequency);
  const values = {
    employeeExternalId,
    employeeName: employeeExternalId
      ? await employeeNameFor(tenantId, employeeExternalId, existing)
      : null,
    category: oneOf(
      body.category,
      STAFF_EXPENSE_CATEGORIES.map((c) => c.value),
      "Categoría",
    ),
    concept: concept.slice(0, 120),
    amount: amountOf(body.amount, "Monto"),
    frequency,
    expenseDate: noon(dayOf(body.expenseDate, "Fecha")),
    status: oneOf(body.status ?? statuses[0], statuses, "Estado"),
    paymentMethod: oneOf(
      body.paymentMethod ?? "transferencia",
      PAYROLL_PAYMENT_METHODS.map((m) => m.value),
      "Método de pago",
    ),
    notes: text(body.notes) || null,
    updatedAt: new Date(),
  };

  if (existing) {
    await db.update(staffExpenses).set(values).where(where);
    return NextResponse.json({ ok: true, id, created: false });
  }
  const newId = randomUUID();
  await db
    .insert(staffExpenses)
    .values({ id: newId, tenantId, createdByUserId: userId, ...values });
  return NextResponse.json({ ok: true, id: newId, created: true });
});
