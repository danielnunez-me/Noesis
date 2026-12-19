import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import {
  getAppSession,
  sessionHasPermission,
} from "@/lib/auth/session";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import { getDb } from "@/lib/db/client";
import { partners } from "@/lib/db/schema";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";

function asAmount(v: unknown): string | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  if (!Number.isFinite(n)) return null;
  return String(n);
}

function asPercent(v: unknown): string | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(String(v).replace(",", "."));
  if (!Number.isFinite(n) || n < 0) return null;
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

function requireManageSession() {
  return getAppSession().then(async (session) => {
    if (!session) {
      return { error: NextResponse.json({ error: "No autenticado" }, { status: 401 }) };
    }
    if (
      !sessionHasPermission(session, PERMISSIONS.DATA_MANAGE) &&
      !sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE)
    ) {
      return { error: NextResponse.json({ error: "Sin permiso" }, { status: 403 }) };
    }
    return { session };
  });
}

async function sumOwnershipPercent(
  tenantId: string,
  excludeId?: string,
): Promise<number> {
  const db = getDb();
  const conditions = [
    eq(partners.tenantId, tenantId),
    isNull(partners.deletedAt),
  ];
  if (excludeId) {
    conditions.push(sql`${partners.id} <> ${excludeId}`);
  }
  const [row] = await db
    .select({
      total: sql<string>`coalesce(sum(${partners.ownershipPercent}), 0)`,
    })
    .from(partners)
    .where(and(...conditions));
  const n = Number(row?.total ?? 0);
  return Number.isFinite(n) ? n : 0;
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
  const row = await db.query.partners.findFirst({
    where: and(eq(partners.id, id), eq(partners.tenantId, tenantId)),
  });
  if (!row) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
  await db
    .update(partners)
    .set({ deletedAt: new Date(), updatedAt: new Date() })
    .where(eq(partners.id, row.id));
  return NextResponse.json({ ok: true, softDeleted: true });
}

/**
 * Create or update a Solo Local socio.
 * POST { id?, fullName, phone?, email?, ownershipPercent, capital?,
 *        joinedAt?, status, notes? }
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

  const fullName = String(
    body.fullName ?? body.nombreCompleto ?? body.nombre ?? "",
  ).trim();
  if (!fullName) {
    return NextResponse.json(
      { error: "nombre completo requerido" },
      { status: 400 },
    );
  }
  const ownershipPercent = asPercent(
    body.ownershipPercent ?? body.participacionPct ?? body.participacion,
  );
  if (ownershipPercent == null) {
    return NextResponse.json(
      { error: "% participación inválido" },
      { status: 400 },
    );
  }
  const capitalRaw = body.capital ?? body.inversion ?? body.capitalInversion;
  const capital =
    capitalRaw == null || capitalRaw === ""
      ? null
      : asAmount(capitalRaw);
  if (capitalRaw != null && capitalRaw !== "" && capital == null) {
    return NextResponse.json({ error: "capital inválido" }, { status: 400 });
  }
  const statusRaw = String(body.status ?? body.estado ?? "activo")
    .trim()
    .toLowerCase();
  const status = statusRaw === "inactivo" ? "inactivo" : "activo";
  const now = new Date();
  const db = getDb();
  const id = String(body.id ?? "").trim() || randomUUID();

  const values = {
    fullName,
    phone: String(body.phone ?? body.telefono ?? "").trim() || null,
    email: String(body.email ?? "").trim() || null,
    ownershipPercent,
    capital,
    joinedAt: asDate(body.joinedAt ?? body.fechaIngreso ?? body.fecha),
    status,
    notes: String(body.notes ?? body.notas ?? "").trim() || null,
    updatedAt: now,
  };

  const existing = await db.query.partners.findFirst({
    where: and(eq(partners.id, id), eq(partners.tenantId, tenantId)),
  });

  if (existing) {
    if (existing.deletedAt) {
      return NextResponse.json(
        { error: "Registro eliminado (soft-delete). No se puede editar." },
        { status: 409 },
      );
    }
    await db.update(partners).set(values).where(eq(partners.id, existing.id));
    const totalPct = await sumOwnershipPercent(tenantId);
    return NextResponse.json({
      ok: true,
      id: existing.id,
      created: false,
      totalOwnershipPercent: totalPct,
    });
  }

  await db.insert(partners).values({
    id,
    tenantId,
    createdByUserId: session.userId,
    ...values,
    createdAt: now,
  });
  const totalPct = await sumOwnershipPercent(tenantId);
  return NextResponse.json({
    ok: true,
    id,
    created: true,
    totalOwnershipPercent: totalPct,
  });
}

/** Optional list endpoint (Datos page also loads via /api/settings/datos?resource=socios). */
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
    .from(partners)
    .where(
      and(
        eq(partners.tenantId, tenantId),
        includeDeleted ? undefined : isNull(partners.deletedAt),
      ),
    )
    .orderBy(asc(partners.fullName))
    .limit(limit);
  const totalOwnershipPercent = await sumOwnershipPercent(tenantId);
  return NextResponse.json({
    rows,
    writableResource: "socios",
    totalOwnershipPercent,
  });
}
