import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { desc, eq } from "drizzle-orm";
import { getAppSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { manualEntries } from "@/lib/db/schema";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";

export async function GET() {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const db = getDb();
  const rows = await db
    .select()
    .from(manualEntries)
    .where(eq(manualEntries.tenantId, tenantId))
    .orderBy(desc(manualEntries.updatedAt))
    .limit(100);
  return NextResponse.json({ entries: rows });
}

export async function POST(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const body = (await req.json().catch(() => null)) as {
    title?: string;
    body?: string;
    category?: string;
  } | null;
  const title = body?.title?.trim();
  if (!title) {
    return NextResponse.json({ error: "title requerido" }, { status: 400 });
  }
  const db = getDb();
  const id = randomUUID();
  const now = new Date();
  await db.insert(manualEntries).values({
    id,
    tenantId,
    createdByUserId: session.userId,
    category: body?.category?.trim() || "general",
    title,
    body: body?.body?.trim() || null,
    createdAt: now,
    updatedAt: now,
  });
  return NextResponse.json({ ok: true, id });
}

export async function DELETE(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id requerido" }, { status: 400 });
  }
  const db = getDb();
  const row = await db.query.manualEntries.findFirst({
    where: eq(manualEntries.id, id),
  });
  if (!row || row.tenantId !== tenantId) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
  await db.delete(manualEntries).where(eq(manualEntries.id, id));
  return NextResponse.json({ ok: true });
}
