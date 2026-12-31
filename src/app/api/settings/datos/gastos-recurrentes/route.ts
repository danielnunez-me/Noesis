import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import {
  getAppSession,
  sessionHasPermission,
} from "@/lib/auth/session";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import { getDb } from "@/lib/db/client";
import { recurringExpenses } from "@/lib/db/schema";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import { isRecurringFrequency } from "@/modules/datos/recurring-occurrences";
import { mapRecurringTemplate } from "@/modules/datos/project-expenses";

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
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) {
    return new Date(`${s}T12:00:00.000Z`);
  }
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

function asInt(v: unknown, fallback: number): number {
  if (v == null || v === "") return fallback;
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.floor(n);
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

/** Soft-delete template. Paid expense rows stay. Never Loyverse. */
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
  const row = await db.query.recurringExpenses.findFirst({
    where: and(
      eq(recurringExpenses.id, id),
      eq(recurringExpenses.tenantId, tenantId),
    ),
  });
  if (!row) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
  await db
    .update(recurringExpenses)
    .set({
      deletedAt: new Date(),
      active: false,
      updatedAt: new Date(),
    })
    .where(eq(recurringExpenses.id, row.id));
  return NextResponse.json({ ok: true, softDeleted: true });
}

/** Pause / activate without rewriting the template amounts. */
export async function PATCH(req: NextRequest) {
  const gate = await requireManageSession();
  if ("error" in gate && gate.error) return gate.error;
  const session = gate.session!;
  const tenantId = resolveDataTenantId(session.tenantId);
  const body = (await req.json().catch(() => null)) as Record<
    string,
    unknown
  > | null;
  const id = String(body?.id ?? "").trim();
  if (!id) {
    return NextResponse.json({ error: "id requerido" }, { status: 400 });
  }
  const db = getDb();
  const row = await db.query.recurringExpenses.findFirst({
    where: and(
      eq(recurringExpenses.id, id),
      eq(recurringExpenses.tenantId, tenantId),
    ),
  });
  if (!row) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
  if (row.deletedAt) {
    return NextResponse.json(
      { error: "Registro eliminado (soft-delete)." },
      { status: 409 },
    );
  }
  const active =
    body?.activo !== undefined
      ? Boolean(body.activo)
      : body?.active !== undefined
        ? Boolean(body.active)
        : !row.active;
  await db
    .update(recurringExpenses)
    .set({ active, updatedAt: new Date() })
    .where(eq(recurringExpenses.id, row.id));
  return NextResponse.json({ ok: true, id: row.id, activo: active });
}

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
  const frequency = String(
    body.frequency ?? body.frecuencia ?? "mensual",
  )
    .trim()
    .toLowerCase();
  if (!isRecurringFrequency(frequency)) {
    return NextResponse.json({ error: "frecuencia inválida" }, { status: 400 });
  }
  const startDate = asDate(body.startDate ?? body.fechaInicio);
  if (!startDate) {
    return NextResponse.json(
      { error: "fecha inicio requerida" },
      { status: 400 },
    );
  }
  const endDate = asDate(body.endDate ?? body.fechaFin);
  const interval = Math.max(1, asInt(body.interval ?? body.intervalo, 1));
  const executionRaw = body.executionDay ?? body.diaEjecucion;
  const executionDay =
    executionRaw == null || executionRaw === ""
      ? null
      : asInt(executionRaw, 0);
  const now = new Date();
  const db = getDb();
  const id = String(body.id ?? "").trim() || randomUUID();
  const active =
    body.activo !== undefined
      ? Boolean(body.activo)
      : body.active !== undefined
        ? Boolean(body.active)
        : true;

  const values = {
    category:
      String(body.category ?? body.categoria ?? "general").trim() || "general",
    concept,
    description:
      String(body.description ?? body.descripcion ?? "").trim() || null,
    payee:
      String(body.payee ?? body.proveedor ?? "").trim() || null,
    paymentMethod:
      String(body.paymentMethod ?? body.metodoPago ?? "efectivo").trim() ||
      "efectivo",
    amount,
    frequency,
    interval,
    executionDay,
    startDate,
    endDate,
    active,
    notes: String(body.notes ?? body.notas ?? "").trim() || null,
    updatedAt: now,
  };

  const existing = await db.query.recurringExpenses.findFirst({
    where: and(
      eq(recurringExpenses.id, id),
      eq(recurringExpenses.tenantId, tenantId),
    ),
  });

  if (existing) {
    if (existing.deletedAt) {
      return NextResponse.json(
        { error: "Registro eliminado (soft-delete). No se puede editar." },
        { status: 409 },
      );
    }
    await db
      .update(recurringExpenses)
      .set(values)
      .where(eq(recurringExpenses.id, existing.id));
    return NextResponse.json({ ok: true, id: existing.id, created: false });
  }

  await db.insert(recurringExpenses).values({
    id,
    tenantId,
    createdByUserId: session.userId,
    ...values,
    createdAt: now,
  });
  return NextResponse.json({ ok: true, id, created: true });
}

export async function GET(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const includeDeleted =
    req.nextUrl.searchParams.get("includeDeleted") === "1";
  const db = getDb();
  const rows = await db
    .select()
    .from(recurringExpenses)
    .where(
      and(
        eq(recurringExpenses.tenantId, tenantId),
        includeDeleted ? undefined : isNull(recurringExpenses.deletedAt),
      ),
    )
    .orderBy(desc(recurringExpenses.updatedAt));
  return NextResponse.json({
    rows: rows.map(mapRecurringTemplate),
    writableResource: "gastos_recurrentes",
  });
}
