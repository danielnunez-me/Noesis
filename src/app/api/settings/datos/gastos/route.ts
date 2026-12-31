import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  getAppSession,
  sessionHasPermission,
} from "@/lib/auth/session";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import { getDb } from "@/lib/db/client";
import { expenses, recurringExpenses } from "@/lib/db/schema";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import {
  isRecurringFrequency,
  parseProjectionId,
  ymdFromUnknown,
} from "@/modules/datos/recurring-occurrences";

function asAmount(v: unknown): string | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return String(n);
}

function asDate(v: unknown): Date | null {
  if (v == null || v === "") return null;
  if (v instanceof Date && !Number.isNaN(v.getTime())) return v;
  const s = String(v).trim();
  // YYYY-MM-DD → noon UTC to keep calendar day stable.
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return new Date(`${s}T12:00:00.000Z`);
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function requireManageSession() {
  return getAppSession().then(async (session) => {
    if (!session) return { error: NextResponse.json({ error: "No autenticado" }, { status: 401 }) };
    if (
      !sessionHasPermission(session, PERMISSIONS.DATA_MANAGE) &&
      !sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE)
    ) {
      return { error: NextResponse.json({ error: "Sin permiso" }, { status: 403 }) };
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
  const row = await db.query.expenses.findFirst({
    where: and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)),
  });
  if (!row) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
  await db
    .update(expenses)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(expenses.id, row.id));
  return NextResponse.json({ ok: true, softDeleted: true });
}

/**
 * Create or update a Solo Local gasto.
 * POST { id?, expenseDate, category, concept, description?, payee?,
 *        paymentMethod, amount, status, receiptNumber?, notes? }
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

  const concept = String(body.concept ?? body.concepto ?? "").trim();
  if (!concept) {
    return NextResponse.json({ error: "concepto requerido" }, { status: 400 });
  }
  const amount = asAmount(body.amount ?? body.monto);
  if (amount == null) {
    return NextResponse.json({ error: "monto inválido" }, { status: 400 });
  }
  const expenseDate =
    asDate(body.expenseDate ?? body.fecha) ?? new Date();
  const category = String(body.category ?? body.categoria ?? "general").trim() || "general";
  const paymentMethod =
    String(body.paymentMethod ?? body.metodoPago ?? "efectivo").trim() ||
    "efectivo";
  const status =
    String(body.status ?? body.estado ?? "pagado").trim() || "pagado";
  const now = new Date();
  const db = getDb();

  const projected = parseProjectionId(String(body.id ?? ""));
  const materialize =
    Boolean(body.materialize) ||
    Boolean(body.esProyectado) ||
    Boolean(projected);
  const recurringId =
    String(body.recurringId ?? body.recurrenteId ?? projected?.templateId ?? "").trim() ||
    null;
  const occurrenceYmd =
    ymdFromUnknown(body.occurrenceDate ?? body.fechaOcurrencia) ??
    projected?.occurrenceYmd ??
    ymdFromUnknown(expenseDate);

  // Materialize a projected occurrence into a real expense row.
  const id = materialize
    ? randomUUID()
    : String(body.id ?? "").trim() || randomUUID();

  if (materialize && recurringId) {
    const tmpl = await db.query.recurringExpenses.findFirst({
      where: and(
        eq(recurringExpenses.id, recurringId),
        eq(recurringExpenses.tenantId, tenantId),
      ),
    });
    if (!tmpl || tmpl.deletedAt) {
      return NextResponse.json(
        { error: "Plantilla recurrente no encontrada" },
        { status: 404 },
      );
    }
    // Avoid duplicate real rows for the same template + occurrence day.
    const day = occurrenceYmd;
    if (day) {
      const siblings = await db
        .select()
        .from(expenses)
        .where(
          and(
            eq(expenses.tenantId, tenantId),
            eq(expenses.recurringId, recurringId),
            isNull(expenses.deletedAt),
          ),
        );
      const clash = siblings.find(
        (r) => ymdFromUnknown(r.expenseDate) === day,
      );
      if (clash) {
        return NextResponse.json({
          ok: true,
          id: clash.id,
          created: false,
          alreadyMaterialized: true,
        });
      }
    }
  }

  const values = {
    expenseDate: occurrenceYmd
      ? new Date(`${occurrenceYmd}T12:00:00.000Z`)
      : expenseDate,
    category,
    concept,
    description:
      String(body.description ?? body.descripcion ?? "").trim() || null,
    payee: String(body.payee ?? body.proveedor ?? body.beneficiario ?? "").trim() || null,
    paymentMethod,
    amount,
    status: materialize && status === "programado" ? "pagado" : status,
    receiptNumber:
      String(body.receiptNumber ?? body.comprobante ?? "").trim() || null,
    notes: String(body.notes ?? body.notas ?? "").trim() || null,
    recurringId,
    updatedAt: now,
  };

  if (!materialize) {
    const existing = await db.query.expenses.findFirst({
      where: and(eq(expenses.id, id), eq(expenses.tenantId, tenantId)),
    });
    if (existing) {
      if (existing.deletedAt) {
        return NextResponse.json(
          { error: "Registro eliminado (soft-delete). No se puede editar." },
          { status: 409 },
        );
      }
      await db
        .update(expenses)
        .set({
          ...values,
          recurringId: existing.recurringId ?? recurringId,
        })
        .where(eq(expenses.id, existing.id));
      return NextResponse.json({ ok: true, id: existing.id, created: false });
    }
  }

  await db.insert(expenses).values({
    id,
    tenantId,
    createdByUserId: session.userId,
    ...values,
    createdAt: now,
  });

  if (recurringId) {
    await db
      .update(recurringExpenses)
      .set({ lastGeneratedAt: values.expenseDate, updatedAt: now })
      .where(
        and(
          eq(recurringExpenses.id, recurringId),
          eq(recurringExpenses.tenantId, tenantId),
        ),
      );
  }

  // Optional: also create a template from Nuevo → Hacer recurrente.
  let createdTemplateId: string | null = null;
  const makeRecurring = body.makeRecurring ?? body.hacerRecurrente;
  if (!materialize && makeRecurring && typeof makeRecurring === "object") {
    const rec = makeRecurring as Record<string, unknown>;
    const frequency = String(rec.frequency ?? rec.frecuencia ?? "mensual")
      .trim()
      .toLowerCase();
    if (isRecurringFrequency(frequency)) {
      createdTemplateId = randomUUID();
      const intervalRaw = rec.interval ?? rec.intervalo ?? 1;
      const interval = Math.max(1, Math.floor(Number(intervalRaw) || 1));
      const execRaw = rec.executionDay ?? rec.diaEjecucion;
      await db.insert(recurringExpenses).values({
        id: createdTemplateId,
        tenantId,
        createdByUserId: session.userId,
        category,
        concept,
        description: values.description,
        payee: values.payee,
        paymentMethod,
        amount,
        frequency,
        interval,
        executionDay:
          execRaw == null || execRaw === ""
            ? null
            : Math.floor(Number(execRaw)),
        startDate: values.expenseDate,
        endDate: asDate(rec.endDate ?? rec.fechaFin),
        active: true,
        lastGeneratedAt: values.expenseDate,
        notes: values.notes,
        createdAt: now,
        updatedAt: now,
      });
      await db
        .update(expenses)
        .set({ recurringId: createdTemplateId, updatedAt: now })
        .where(eq(expenses.id, id));
    }
  }

  return NextResponse.json({
    ok: true,
    id,
    created: true,
    recurringId: createdTemplateId ?? recurringId,
  });
}

/** Optional list endpoint (Datos page also loads via /api/settings/datos?resource=gastos). */
export async function GET(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const includeDeleted =
    req.nextUrl.searchParams.get("includeDeleted") === "1";
  const limit = Math.min(
    5000,
    Math.max(1, Number(req.nextUrl.searchParams.get("limit") ?? 500) || 500),
  );
  const db = getDb();
  const rows = await db
    .select()
    .from(expenses)
    .where(
      and(
        eq(expenses.tenantId, tenantId),
        includeDeleted ? undefined : isNull(expenses.deletedAt),
      ),
    )
    .orderBy(desc(expenses.expenseDate))
    .limit(limit);
  return NextResponse.json({ rows, writableResource: "gastos" });
}
