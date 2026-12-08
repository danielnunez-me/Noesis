import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { getAppSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import {
  manualEntries,
  mirroredCustomers,
  mirroredEmployees,
  mirroredInventoryLevels,
  mirroredItems,
  mirroredReceipts,
  mirroredVariants,
} from "@/lib/db/schema";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";

const RESOURCES = [
  "productos",
  "variantes",
  "clientes",
  "empleados",
  "inventario",
  "recibos",
  "manuales",
] as const;

type Resource = (typeof RESOURCES)[number];

function isResource(v: string): v is Resource {
  return (RESOURCES as readonly string[]).includes(v);
}

/** Table-style browser over Postgres store data (mirrors + manuales). */
export async function GET(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const resource = (req.nextUrl.searchParams.get("resource") ??
    "productos") as string;
  const q = req.nextUrl.searchParams.get("q")?.trim().toLowerCase() ?? "";
  const limit = Math.min(
    100,
    Math.max(1, Number(req.nextUrl.searchParams.get("limit") ?? 50) || 50),
  );

  if (!isResource(resource)) {
    return NextResponse.json(
      { error: "resource inválido", resources: RESOURCES },
      { status: 400 },
    );
  }

  const db = getDb();
  const needle = q ? `%${q}%` : null;

  if (resource === "productos") {
    const rows = await db
      .select({
        id: mirroredItems.id,
        externalId: mirroredItems.externalId,
        name: mirroredItems.name,
        description: mirroredItems.description,
        categoryExternalId: mirroredItems.categoryExternalId,
        trackStock: mirroredItems.trackStock,
        updatedAt: mirroredItems.updatedAt,
      })
      .from(mirroredItems)
      .where(
        and(
          eq(mirroredItems.tenantId, tenantId),
          needle
            ? sql`lower(coalesce(${mirroredItems.name}, '')) like ${needle}`
            : undefined,
        ),
      )
      .orderBy(mirroredItems.name)
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      rows,
    });
  }

  if (resource === "variantes") {
    const rows = await db
      .select({
        id: mirroredVariants.id,
        externalId: mirroredVariants.externalId,
        itemExternalId: mirroredVariants.itemExternalId,
        sku: mirroredVariants.sku,
        barcode: mirroredVariants.barcode,
        price: mirroredVariants.price,
        cost: mirroredVariants.cost,
        updatedAt: mirroredVariants.updatedAt,
      })
      .from(mirroredVariants)
      .where(
        and(
          eq(mirroredVariants.tenantId, tenantId),
          needle
            ? sql`(lower(coalesce(${mirroredVariants.sku}, '')) like ${needle} or lower(coalesce(${mirroredVariants.barcode}, '')) like ${needle})`
            : undefined,
        ),
      )
      .orderBy(mirroredVariants.sku)
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      rows,
    });
  }

  if (resource === "clientes") {
    const rows = await db
      .select({
        id: mirroredCustomers.id,
        externalId: mirroredCustomers.externalId,
        name: mirroredCustomers.name,
        email: mirroredCustomers.email,
        phoneNumber: mirroredCustomers.phoneNumber,
        totalVisits: mirroredCustomers.totalVisits,
        totalSpent: mirroredCustomers.totalSpent,
      })
      .from(mirroredCustomers)
      .where(
        and(
          eq(mirroredCustomers.tenantId, tenantId),
          needle
            ? sql`(lower(coalesce(${mirroredCustomers.name}, '')) like ${needle} or lower(coalesce(${mirroredCustomers.email}, '')) like ${needle})`
            : undefined,
        ),
      )
      .orderBy(desc(mirroredCustomers.totalSpent))
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      rows,
    });
  }

  if (resource === "empleados") {
    const rows = await db
      .select({
        id: mirroredEmployees.id,
        externalId: mirroredEmployees.externalId,
        name: mirroredEmployees.name,
        email: mirroredEmployees.email,
        isOwner: mirroredEmployees.isOwner,
      })
      .from(mirroredEmployees)
      .where(
        and(
          eq(mirroredEmployees.tenantId, tenantId),
          needle
            ? sql`lower(coalesce(${mirroredEmployees.name}, '')) like ${needle}`
            : undefined,
        ),
      )
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      rows,
    });
  }

  if (resource === "inventario") {
    const rows = await db
      .select({
        id: mirroredInventoryLevels.id,
        variantExternalId: mirroredInventoryLevels.variantExternalId,
        storeExternalId: mirroredInventoryLevels.storeExternalId,
        inStock: mirroredInventoryLevels.inStock,
        itemName: mirroredItems.name,
        sku: mirroredVariants.sku,
      })
      .from(mirroredInventoryLevels)
      .leftJoin(
        mirroredVariants,
        and(
          eq(mirroredVariants.tenantId, tenantId),
          eq(
            mirroredVariants.externalId,
            mirroredInventoryLevels.variantExternalId,
          ),
        ),
      )
      .leftJoin(
        mirroredItems,
        and(
          eq(mirroredItems.tenantId, tenantId),
          eq(mirroredItems.externalId, mirroredVariants.itemExternalId),
        ),
      )
      .where(
        and(
          eq(mirroredInventoryLevels.tenantId, tenantId),
          needle
            ? sql`(lower(coalesce(${mirroredItems.name}, '')) like ${needle} or lower(coalesce(${mirroredVariants.sku}, '')) like ${needle})`
            : undefined,
        ),
      )
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      rows,
    });
  }

  if (resource === "recibos") {
    const rows = await db
      .select({
        id: mirroredReceipts.id,
        externalId: mirroredReceipts.externalId,
        receiptNumber: mirroredReceipts.receiptNumber,
        storeExternalId: mirroredReceipts.storeExternalId,
        totalMoney: mirroredReceipts.totalMoney,
        receiptDate: mirroredReceipts.receiptDate,
      })
      .from(mirroredReceipts)
      .where(eq(mirroredReceipts.tenantId, tenantId))
      .orderBy(desc(mirroredReceipts.receiptDate))
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      rows,
    });
  }

  // manuales
  const rows = await db
    .select()
    .from(manualEntries)
    .where(
      and(
        eq(manualEntries.tenantId, tenantId),
        needle
          ? sql`(lower(${manualEntries.title}) like ${needle} or lower(coalesce(${manualEntries.body}, '')) like ${needle})`
          : undefined,
      ),
    )
    .orderBy(desc(manualEntries.updatedAt))
    .limit(limit);
  return NextResponse.json({
    tenantId,
    resource,
    editable: true,
    rows,
  });
}

/** Create or update a manual entry (editable resource only). */
export async function POST(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const body = (await req.json().catch(() => null)) as {
    id?: string;
    title?: string;
    body?: string;
    category?: string;
  } | null;

  const title = body?.title?.trim();
  if (!title) {
    return NextResponse.json({ error: "title requerido" }, { status: 400 });
  }

  const db = getDb();
  const now = new Date();
  if (body?.id) {
    const existing = await db.query.manualEntries.findFirst({
      where: eq(manualEntries.id, body.id),
    });
    if (!existing || existing.tenantId !== tenantId) {
      return NextResponse.json({ error: "No encontrado" }, { status: 404 });
    }
    await db
      .update(manualEntries)
      .set({
        title,
        body: body.body?.trim() || null,
        category: body.category?.trim() || existing.category,
        updatedAt: now,
      })
      .where(eq(manualEntries.id, existing.id));
    return NextResponse.json({ ok: true, id: existing.id });
  }

  const id = randomUUID();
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
