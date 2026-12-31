import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  getAppSession,
  sessionHasPermission,
} from "@/lib/auth/session";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import { getDb } from "@/lib/db/client";
import { mirroredEmployees, payrollRuns } from "@/lib/db/schema";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import {
  GENERAL_PAYROLL_EMPLOYEE_ID,
  generatePayrollPayments,
} from "@/modules/datos/payroll-payments";

function asAmount(v: unknown, fallback = "0"): string | null {
  if (v == null || v === "") return fallback;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return String(n);
}

function asDate(v: unknown): Date | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v;
  const s = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return new Date(`${s}T12:00:00.000Z`);
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function money(n: string): number {
  const v = Number(n);
  return Number.isFinite(v) ? v : 0;
}

function computeNet(parts: {
  baseSalary: string;
  overtimePay: string;
  commissions: string;
  bonuses: string;
  deductions: string;
}): string {
  const net =
    money(parts.baseSalary) +
    money(parts.overtimePay) +
    money(parts.commissions) +
    money(parts.bonuses) -
    money(parts.deductions);
  return String(Math.round(net * 10000) / 10000);
}

function requireManageSession() {
  return getAppSession().then(async (session) => {
    if (!session) {
      return {
        error: NextResponse.json({ error: "No autenticado" }, { status: 401 }),
      };
    }
    if (
      !sessionHasPermission(session, PERMISSIONS.DATA_MANAGE) &&
      !sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE)
    ) {
      return {
        error: NextResponse.json({ error: "Sin permiso" }, { status: 403 }),
      };
    }
    return { session };
  });
}

/** Soft-delete: set deleted_at. Never touches Loyverse. */
export async function DELETE(req: NextRequest) {
  const gate = await requireManageSession();
  if ("error" in gate && gate.error) return gate.error;
  const session = gate.session!;
  const tenantId = resolveDataTenantId(session.tenantId);
  const id = req.nextUrl.searchParams.get("id")?.trim();
  if (!id) {
    return NextResponse.json({ error: "id requerido" }, { status: 400 });
  }
  const db = getDb();
  const row = await db.query.payrollRuns.findFirst({
    where: and(eq(payrollRuns.id, id), eq(payrollRuns.tenantId, tenantId)),
  });
  if (!row) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
  await db
    .update(payrollRuns)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(payrollRuns.id, row.id));
  return NextResponse.json({ ok: true, softDeleted: true });
}

/**
 * Create or update a Solo Local nómina run.
 * POST { id?, employeeExternalId, periodStart, periodEnd, baseSalary,
 *        overtimePay?, commissions?, bonuses?, deductions?, paymentMethod,
 *        paidAt?, status, notes? }
 */
export async function POST(req: NextRequest) {
  const gate = await requireManageSession();
  if ("error" in gate && gate.error) return gate.error;
  const session = gate.session!;
  const tenantId = resolveDataTenantId(session.tenantId);
  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  if (!body) {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const employeeExternalId = String(
    body.employeeExternalId ?? body.empleadoExternalId ?? body.empleado ?? "",
  ).trim();
  if (!employeeExternalId) {
    return NextResponse.json({ error: "empleado requerido" }, { status: 400 });
  }

  const periodStart = asDate(body.periodStart ?? body.periodoInicio);
  const periodEnd = asDate(body.periodEnd ?? body.periodoFin);
  if (!periodStart || !periodEnd) {
    return NextResponse.json(
      { error: "período inicio/fin requerido" },
      { status: 400 },
    );
  }
  if (periodEnd.getTime() < periodStart.getTime()) {
    return NextResponse.json(
      { error: "período fin debe ser ≥ inicio" },
      { status: 400 },
    );
  }

  const baseSalary = asAmount(body.baseSalary ?? body.salarioBase, "0");
  const overtimePay = asAmount(
    body.overtimePay ?? body.horasExtra ?? body.horasExtras,
    "0",
  );
  const commissions = asAmount(body.commissions ?? body.comisiones, "0");
  const bonuses = asAmount(body.bonuses ?? body.bonos, "0");
  const deductions = asAmount(body.deductions ?? body.deducciones, "0");
  if (
    baseSalary == null ||
    overtimePay == null ||
    commissions == null ||
    bonuses == null ||
    deductions == null
  ) {
    return NextResponse.json({ error: "montos inválidos" }, { status: 400 });
  }

  const statusRaw = String(body.status ?? body.estado ?? "pendiente")
    .trim()
    .toLowerCase();
  const status = statusRaw === "pagado" ? "pagado" : "pendiente";
  const paymentMethod =
    String(
      body.paymentMethod ?? body.metodoPago ?? "transferencia",
    ).trim() || "transferencia";
  const paidAt = asDate(body.paidAt ?? body.fechaPago);
  const netTotal = computeNet({
    baseSalary,
    overtimePay,
    commissions,
    bonuses,
    deductions,
  });

  const db = getDb();
  const now = new Date();
  const id = String(body.id ?? "").trim() || randomUUID();
  const existing = await db.query.payrollRuns.findFirst({
    where: and(eq(payrollRuns.id, id), eq(payrollRuns.tenantId, tenantId)),
  });
  // "General" is only valid on a generated staff expense that already uses it.
  const generalOk =
    employeeExternalId === GENERAL_PAYROLL_EMPLOYEE_ID &&
    existing?.employeeExternalId === GENERAL_PAYROLL_EMPLOYEE_ID;
  const emp = generalOk
    ? null
    : await db.query.mirroredEmployees.findFirst({
        where: and(
          eq(mirroredEmployees.tenantId, tenantId),
          eq(mirroredEmployees.externalId, employeeExternalId),
        ),
      });
  if (
    employeeExternalId === GENERAL_PAYROLL_EMPLOYEE_ID &&
    !generalOk
  ) {
    return NextResponse.json(
      { error: "Empleado no encontrado" },
      { status: 400 },
    );
  }
  const employeeName = generalOk
    ? existing!.employeeName
    : String(body.employeeName ?? body.empleadoNombre ?? "").trim() ||
      emp?.name?.trim() ||
      employeeExternalId;
  const values = {
    employeeExternalId,
    employeeName,
    periodStart,
    periodEnd,
    baseSalary,
    overtimePay,
    commissions,
    bonuses,
    deductions,
    netTotal,
    paymentMethod,
    paidAt,
    status,
    notes: String(body.notes ?? body.notas ?? "").trim() || null,
    updatedAt: now,
  };

  if (existing) {
    if (existing.deletedAt) {
      return NextResponse.json(
        { error: "Registro eliminado (soft-delete). No se puede editar." },
        { status: 409 },
      );
    }
    await db
      .update(payrollRuns)
      .set(values)
      .where(eq(payrollRuns.id, existing.id));
    return NextResponse.json({
      ok: true,
      id: existing.id,
      created: false,
      netTotal,
    });
  }

  await db.insert(payrollRuns).values({
    id,
    tenantId,
    createdByUserId: session.userId,
    ...values,
    createdAt: now,
  });
  return NextResponse.json({ ok: true, id, created: true, netTotal });
}

/** Optional list endpoint (Datos also loads via /api/settings/datos?resource=nomina). */
export async function GET(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  await generatePayrollPayments(tenantId);
  const includeDeleted =
    req.nextUrl.searchParams.get("includeDeleted") === "1";
  const limit = Math.min(
    5000,
    Math.max(1, Number(req.nextUrl.searchParams.get("limit") ?? 500) || 500),
  );
  const db = getDb();
  const rows = await db
    .select()
    .from(payrollRuns)
    .where(
      and(
        eq(payrollRuns.tenantId, tenantId),
        includeDeleted ? undefined : isNull(payrollRuns.deletedAt),
      ),
    )
    .orderBy(desc(payrollRuns.periodEnd))
    .limit(limit);
  return NextResponse.json({ rows, writableResource: "nomina" });
}
