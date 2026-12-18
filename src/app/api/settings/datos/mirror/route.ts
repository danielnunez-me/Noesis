import { NextRequest, NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  getAppSession,
  sessionHasPermission,
} from "@/lib/auth/session";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import { getDb } from "@/lib/db/client";
import {
  mirroredCategories,
  mirroredCustomers,
  mirroredDiscounts,
  mirroredEmployees,
  mirroredInventoryLevels,
  mirroredItems,
  mirroredModifiers,
  mirroredPosDevices,
  mirroredSuppliers,
  mirroredTaxes,
  mirroredVariants,
  posConnections,
} from "@/lib/db/schema";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import { composeVariantName } from "@/modules/sync/loyverse-item-shape";
import { LOCAL_CONNECTION_ID } from "@/modules/sync/ensure-local-connection";
import {
  deleteLocalInventoryCount,
  deleteLocalPurchaseOrder,
  deleteLocalStockAdjustment,
} from "@/modules/sync/loyverse-backoffice-write";

function stableId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

function asNullableString(v: unknown): string | null {
  if (v == null) return null;
  const s = String(v).trim();
  return s ? s : null;
}

function asNullableNumeric(v: unknown): string | null {
  if (v == null || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return String(n);
}

async function resolveMirrorConnectionId(tenantId: string): Promise<string> {
  const db = getDb();
  const preferred = await db.query.posConnections.findFirst({
    where: eq(posConnections.id, LOCAL_CONNECTION_ID),
  });
  if (preferred?.tenantId === tenantId) return preferred.id;
  const any = await db.query.posConnections.findFirst({
    where: eq(posConnections.tenantId, tenantId),
  });
  if (!any) {
    throw new Error(
      "Sin conexión POS para crear registros locales. Configura Loyverse primero.",
    );
  }
  return any.id;
}

/**
 * Local-only mirror updates (Postgres). Does not call Loyverse.
 * POST { resource, externalId, patch, variants?, inventory? }
 */
export async function POST(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (
    !sessionHasPermission(session, PERMISSIONS.DATA_MANAGE) &&
    !sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE)
  ) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }

  const tenantId = resolveDataTenantId(session.tenantId);
  const body = (await req.json().catch(() => null)) as {
    resource?: string;
    externalId?: string;
    patch?: Record<string, unknown>;
    variants?: Array<Record<string, unknown>>;
    inventory?: Array<{
      variantExternalId: string;
      storeExternalId: string;
      inStock: number | null;
    }>;
  } | null;

  const resource = body?.resource?.trim();
  const externalId = body?.externalId?.trim();
  if (!resource || !externalId) {
    return NextResponse.json(
      { error: "resource y externalId son requeridos" },
      { status: 400 },
    );
  }

  const db = getDb();
  const now = new Date();
  const patch = body?.patch ?? {};

  try {
    if (resource === "items") {
      let existing = await db.query.mirroredItems.findFirst({
        where: and(
          eq(mirroredItems.tenantId, tenantId),
          eq(mirroredItems.externalId, externalId),
        ),
      });
      if (!existing) {
        const connectionId = await resolveMirrorConnectionId(tenantId);
        const id = stableId("item", tenantId, externalId);
        await db.insert(mirroredItems).values({
          id,
          tenantId,
          connectionId,
          externalId,
          name: patch.name != null ? String(patch.name) : "Sin nombre",
          description: asNullableString(patch.description),
          categoryExternalId: asNullableString(patch.categoryExternalId),
          trackStock:
            typeof patch.trackStock === "boolean" ? patch.trackStock : false,
          sku: asNullableString(patch.sku),
          barcode: asNullableString(patch.barcode),
          price: asNullableNumeric(patch.price),
          cost: asNullableNumeric(patch.cost),
          option1Name: asNullableString(patch.option1Name),
          option2Name: asNullableString(patch.option2Name),
          option3Name: asNullableString(patch.option3Name),
          raw: { __localOnly: true, ...patch },
          createdAt: now,
          updatedAt: now,
        });
        existing = await db.query.mirroredItems.findFirst({
          where: eq(mirroredItems.id, id),
        });
        if (!existing) {
          return NextResponse.json(
            { error: "No se pudo crear el producto local" },
            { status: 500 },
          );
        }
      }

      await db
        .update(mirroredItems)
        .set({
          name:
            patch.name != null ? String(patch.name) : existing.name,
          description:
            patch.description !== undefined
              ? asNullableString(patch.description)
              : existing.description,
          categoryExternalId:
            patch.categoryExternalId !== undefined
              ? asNullableString(patch.categoryExternalId)
              : existing.categoryExternalId,
          trackStock:
            typeof patch.trackStock === "boolean"
              ? patch.trackStock
              : existing.trackStock,
          sku:
            patch.sku !== undefined
              ? asNullableString(patch.sku)
              : existing.sku,
          barcode:
            patch.barcode !== undefined
              ? asNullableString(patch.barcode)
              : existing.barcode,
          price:
            patch.price !== undefined
              ? asNullableNumeric(patch.price)
              : existing.price,
          cost:
            patch.cost !== undefined
              ? asNullableNumeric(patch.cost)
              : existing.cost,
          option1Name:
            patch.option1Name !== undefined
              ? asNullableString(patch.option1Name)
              : existing.option1Name,
          option2Name:
            patch.option2Name !== undefined
              ? asNullableString(patch.option2Name)
              : existing.option2Name,
          option3Name:
            patch.option3Name !== undefined
              ? asNullableString(patch.option3Name)
              : existing.option3Name,
          updatedAt: now,
        })
        .where(eq(mirroredItems.id, existing.id));

      for (const v of body?.variants ?? []) {
        const vExt = String(v.externalId ?? "").trim();
        if (!vExt) continue;
        const option1Value = asNullableString(v.option1Value);
        const option2Value = asNullableString(v.option2Value);
        const option3Value = asNullableString(v.option3Value);
        const sku = asNullableString(v.sku);
        const name =
          asNullableString(v.name) ||
          composeVariantName(String(patch.name ?? existing.name ?? ""), {
            option1Value,
            option2Value,
            option3Value,
            sku,
          });
        const vPayload = {
          name,
          sku,
          barcode: asNullableString(v.barcode),
          price: asNullableNumeric(v.price),
          cost: asNullableNumeric(v.cost),
          option1Value,
          option2Value,
          option3Value,
          itemExternalId: externalId,
          updatedAt: now,
        };
        const vExisting = await db.query.mirroredVariants.findFirst({
          where: and(
            eq(mirroredVariants.tenantId, tenantId),
            eq(mirroredVariants.externalId, vExt),
          ),
        });
        if (!vExisting) {
          await db.insert(mirroredVariants).values({
            id: stableId("variant", tenantId, vExt),
            tenantId,
            connectionId: existing.connectionId,
            externalId: vExt,
            ...vPayload,
            createdAt: now,
          });
        } else {
          await db
            .update(mirroredVariants)
            .set(vPayload)
            .where(eq(mirroredVariants.id, vExisting.id));
        }
      }

      for (const inv of body?.inventory ?? []) {
        const variantExternalId = String(inv.variantExternalId ?? "").trim();
        const storeExternalId = String(inv.storeExternalId ?? "").trim();
        if (!variantExternalId || !storeExternalId) continue;
        const inStock =
          inv.inStock == null || Number.isNaN(Number(inv.inStock))
            ? null
            : Math.trunc(Number(inv.inStock));
        const existingInv = await db.query.mirroredInventoryLevels.findFirst({
          where: and(
            eq(mirroredInventoryLevels.tenantId, tenantId),
            eq(mirroredInventoryLevels.variantExternalId, variantExternalId),
            eq(mirroredInventoryLevels.storeExternalId, storeExternalId),
          ),
        });
        if (!existingInv) {
          await db.insert(mirroredInventoryLevels).values({
            id: randomUUID(),
            tenantId,
            connectionId: existing.connectionId,
            variantExternalId,
            storeExternalId,
            inStock,
            updatedAt: now,
          });
        } else {
          await db
            .update(mirroredInventoryLevels)
            .set({ inStock, updatedAt: now })
            .where(eq(mirroredInventoryLevels.id, existingInv.id));
        }
      }

      return NextResponse.json({ ok: true, mode: "local", resource: "items" });
    }

    if (resource === "categories") {
      const existing = await db.query.mirroredCategories.findFirst({
        where: and(
          eq(mirroredCategories.tenantId, tenantId),
          eq(mirroredCategories.externalId, externalId),
        ),
      });
      if (!existing) {
        const connectionId = await resolveMirrorConnectionId(tenantId);
        await db.insert(mirroredCategories).values({
          id: stableId("cat", tenantId, externalId),
          tenantId,
          connectionId,
          externalId,
          name: patch.name != null ? String(patch.name) : "Sin nombre",
          color: asNullableString(patch.color),
          raw: { __localOnly: true, ...patch },
          createdAt: now,
          updatedAt: now,
        });
        return NextResponse.json({
          ok: true,
          mode: "local",
          created: true,
          resource,
        });
      }
      await db
        .update(mirroredCategories)
        .set({
          name: patch.name != null ? String(patch.name) : existing.name,
          color:
            patch.color !== undefined
              ? asNullableString(patch.color)
              : existing.color,
          updatedAt: now,
        })
        .where(eq(mirroredCategories.id, existing.id));
      return NextResponse.json({ ok: true, mode: "local", resource });
    }

    if (resource === "customers") {
      const existing = await db.query.mirroredCustomers.findFirst({
        where: and(
          eq(mirroredCustomers.tenantId, tenantId),
          eq(mirroredCustomers.externalId, externalId),
        ),
      });
      if (!existing) {
        const connectionId = await resolveMirrorConnectionId(tenantId);
        await db.insert(mirroredCustomers).values({
          id: stableId("cust", tenantId, externalId),
          tenantId,
          connectionId,
          externalId,
          name: patch.name != null ? String(patch.name) : "Sin nombre",
          email: asNullableString(patch.email),
          phoneNumber: asNullableString(patch.phoneNumber),
          address: asNullableString(patch.address),
          city: asNullableString(patch.city),
          region: asNullableString(patch.region),
          postalCode: asNullableString(patch.postalCode),
          countryCode: asNullableString(patch.countryCode),
          customerCode: asNullableString(patch.customerCode),
          note: asNullableString(patch.note),
          totalPoints: asNullableNumeric(patch.totalPoints),
          raw: { __localOnly: true, ...patch },
          createdAt: now,
          updatedAt: now,
        });
        return NextResponse.json({
          ok: true,
          mode: "local",
          created: true,
          resource,
        });
      }
      await db
        .update(mirroredCustomers)
        .set({
          name: patch.name != null ? String(patch.name) : existing.name,
          email:
            patch.email !== undefined
              ? asNullableString(patch.email)
              : existing.email,
          phoneNumber:
            patch.phoneNumber !== undefined
              ? asNullableString(patch.phoneNumber)
              : existing.phoneNumber,
          address:
            patch.address !== undefined
              ? asNullableString(patch.address)
              : existing.address,
          city:
            patch.city !== undefined
              ? asNullableString(patch.city)
              : existing.city,
          region:
            patch.region !== undefined
              ? asNullableString(patch.region)
              : existing.region,
          postalCode:
            patch.postalCode !== undefined
              ? asNullableString(patch.postalCode)
              : existing.postalCode,
          countryCode:
            patch.countryCode !== undefined
              ? asNullableString(patch.countryCode)
              : existing.countryCode,
          customerCode:
            patch.customerCode !== undefined
              ? asNullableString(patch.customerCode)
              : existing.customerCode,
          note:
            patch.note !== undefined
              ? asNullableString(patch.note)
              : existing.note,
          totalPoints:
            patch.totalPoints !== undefined
              ? asNullableNumeric(patch.totalPoints)
              : existing.totalPoints,
          updatedAt: now,
        })
        .where(eq(mirroredCustomers.id, existing.id));
      return NextResponse.json({ ok: true, mode: "local", resource });
    }

    if (resource === "suppliers") {
      const existing = await db.query.mirroredSuppliers.findFirst({
        where: and(
          eq(mirroredSuppliers.tenantId, tenantId),
          eq(mirroredSuppliers.externalId, externalId),
        ),
      });
      if (!existing) {
        const connectionId = await resolveMirrorConnectionId(tenantId);
        await db.insert(mirroredSuppliers).values({
          id: stableId("sup", tenantId, externalId),
          tenantId,
          connectionId,
          externalId,
          name: patch.name != null ? String(patch.name) : "Sin nombre",
          contact: asNullableString(patch.contact),
          email: asNullableString(patch.email),
          phoneNumber: asNullableString(patch.phoneNumber),
          website: asNullableString(patch.website),
          address1: asNullableString(patch.address1),
          address2: asNullableString(patch.address2),
          city: asNullableString(patch.city),
          region: asNullableString(patch.region),
          postalCode: asNullableString(patch.postalCode),
          countryCode: asNullableString(patch.countryCode)?.toUpperCase() ?? null,
          note: asNullableString(patch.note),
          raw: { __localOnly: true, ...patch },
          createdAt: now,
          updatedAt: now,
        });
        return NextResponse.json({
          ok: true,
          mode: "local",
          created: true,
          resource,
        });
      }
      await db
        .update(mirroredSuppliers)
        .set({
          name: patch.name != null ? String(patch.name) : existing.name,
          contact:
            patch.contact !== undefined
              ? asNullableString(patch.contact)
              : existing.contact,
          email:
            patch.email !== undefined
              ? asNullableString(patch.email)
              : existing.email,
          phoneNumber:
            patch.phoneNumber !== undefined
              ? asNullableString(patch.phoneNumber)
              : existing.phoneNumber,
          website:
            patch.website !== undefined
              ? asNullableString(patch.website)
              : existing.website,
          address1:
            patch.address1 !== undefined
              ? asNullableString(patch.address1)
              : existing.address1,
          address2:
            patch.address2 !== undefined
              ? asNullableString(patch.address2)
              : existing.address2,
          city:
            patch.city !== undefined
              ? asNullableString(patch.city)
              : existing.city,
          region:
            patch.region !== undefined
              ? asNullableString(patch.region)
              : existing.region,
          postalCode:
            patch.postalCode !== undefined
              ? asNullableString(patch.postalCode)
              : existing.postalCode,
          countryCode:
            patch.countryCode !== undefined
              ? asNullableString(patch.countryCode)?.toUpperCase() ?? null
              : existing.countryCode,
          note:
            patch.note !== undefined
              ? asNullableString(patch.note)
              : existing.note,
          updatedAt: now,
        })
        .where(eq(mirroredSuppliers.id, existing.id));
      return NextResponse.json({ ok: true, mode: "local", resource });
    }

    if (resource === "discounts") {
      const parseStoreIds = (v: unknown): string[] => {
        if (Array.isArray(v)) return v.map(String).map((s) => s.trim()).filter(Boolean);
        if (typeof v === "string") {
          return v
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
        }
        return [];
      };
      const existing = await db.query.mirroredDiscounts.findFirst({
        where: and(
          eq(mirroredDiscounts.tenantId, tenantId),
          eq(mirroredDiscounts.externalId, externalId),
        ),
      });
      if (!existing) {
        const connectionId = await resolveMirrorConnectionId(tenantId);
        await db.insert(mirroredDiscounts).values({
          id: stableId("disc", tenantId, externalId),
          tenantId,
          connectionId,
          externalId,
          name: patch.name != null ? String(patch.name) : "Sin nombre",
          type: patch.type != null ? String(patch.type) : "FIXED_PERCENT",
          discountPercent: asNullableNumeric(patch.discountPercent),
          discountAmount: asNullableNumeric(patch.discountAmount),
          restrictedAccess: Boolean(patch.restrictedAccess),
          storeExternalIds: parseStoreIds(patch.storeExternalIds),
          raw: { __localOnly: true, ...patch },
          createdAt: now,
          updatedAt: now,
        });
        return NextResponse.json({
          ok: true,
          mode: "local",
          created: true,
          resource,
        });
      }
      await db
        .update(mirroredDiscounts)
        .set({
          name: patch.name != null ? String(patch.name) : existing.name,
          type: patch.type != null ? String(patch.type) : existing.type,
          discountPercent:
            patch.discountPercent !== undefined
              ? asNullableNumeric(patch.discountPercent)
              : existing.discountPercent,
          discountAmount:
            patch.discountAmount !== undefined
              ? asNullableNumeric(patch.discountAmount)
              : existing.discountAmount,
          restrictedAccess:
            patch.restrictedAccess !== undefined
              ? Boolean(patch.restrictedAccess)
              : existing.restrictedAccess,
          storeExternalIds:
            patch.storeExternalIds !== undefined
              ? parseStoreIds(patch.storeExternalIds)
              : existing.storeExternalIds,
          updatedAt: now,
        })
        .where(eq(mirroredDiscounts.id, existing.id));
      return NextResponse.json({ ok: true, mode: "local", resource });
    }

    if (resource === "modifiers") {
      const existing = await db.query.mirroredModifiers.findFirst({
        where: and(
          eq(mirroredModifiers.tenantId, tenantId),
          eq(mirroredModifiers.externalId, externalId),
        ),
      });
      if (!existing) {
        const connectionId = await resolveMirrorConnectionId(tenantId);
        await db.insert(mirroredModifiers).values({
          id: stableId("mod", tenantId, externalId),
          tenantId,
          connectionId,
          externalId,
          name: patch.name != null ? String(patch.name) : "Sin nombre",
          raw: { __localOnly: true, ...patch },
          createdAt: now,
          updatedAt: now,
        });
        return NextResponse.json({
          ok: true,
          mode: "local",
          created: true,
          resource,
        });
      }
      await db
        .update(mirroredModifiers)
        .set({
          name: patch.name != null ? String(patch.name) : existing.name,
          updatedAt: now,
        })
        .where(eq(mirroredModifiers.id, existing.id));
      return NextResponse.json({ ok: true, mode: "local", resource });
    }

    if (resource === "taxes") {
      const existing = await db.query.mirroredTaxes.findFirst({
        where: and(
          eq(mirroredTaxes.tenantId, tenantId),
          eq(mirroredTaxes.externalId, externalId),
        ),
      });
      if (!existing) {
        const connectionId = await resolveMirrorConnectionId(tenantId);
        await db.insert(mirroredTaxes).values({
          id: stableId("tax", tenantId, externalId),
          tenantId,
          connectionId,
          externalId,
          name: patch.name != null ? String(patch.name) : "Sin nombre",
          type: asNullableString(patch.type),
          rate: asNullableNumeric(patch.rate),
          raw: { __localOnly: true, ...patch },
          createdAt: now,
          updatedAt: now,
        });
        return NextResponse.json({
          ok: true,
          mode: "local",
          created: true,
          resource,
        });
      }
      await db
        .update(mirroredTaxes)
        .set({
          name: patch.name != null ? String(patch.name) : existing.name,
          type:
            patch.type !== undefined
              ? asNullableString(patch.type)
              : existing.type,
          rate:
            patch.rate !== undefined
              ? asNullableNumeric(patch.rate)
              : existing.rate,
          updatedAt: now,
        })
        .where(eq(mirroredTaxes.id, existing.id));
      return NextResponse.json({ ok: true, mode: "local", resource });
    }

    if (resource === "pos_devices") {
      const existing = await db.query.mirroredPosDevices.findFirst({
        where: and(
          eq(mirroredPosDevices.tenantId, tenantId),
          eq(mirroredPosDevices.externalId, externalId),
        ),
      });
      if (!existing) {
        const connectionId = await resolveMirrorConnectionId(tenantId);
        await db.insert(mirroredPosDevices).values({
          id: stableId("pos", tenantId, externalId),
          tenantId,
          connectionId,
          externalId,
          name: patch.name != null ? String(patch.name) : "Sin nombre",
          storeExternalId: asNullableString(patch.storeExternalId),
          raw: { __localOnly: true, ...patch },
          createdAt: now,
          updatedAt: now,
        });
        return NextResponse.json({
          ok: true,
          mode: "local",
          created: true,
          resource,
        });
      }
      await db
        .update(mirroredPosDevices)
        .set({
          name: patch.name != null ? String(patch.name) : existing.name,
          storeExternalId:
            patch.storeExternalId !== undefined
              ? asNullableString(patch.storeExternalId)
              : existing.storeExternalId,
          updatedAt: now,
        })
        .where(eq(mirroredPosDevices.id, existing.id));
      return NextResponse.json({ ok: true, mode: "local", resource });
    }

    // Empleados: local-only «Rol» — never written to Loyverse.
    if (resource === "employees") {
      const existing = await db.query.mirroredEmployees.findFirst({
        where: and(
          eq(mirroredEmployees.tenantId, tenantId),
          eq(mirroredEmployees.externalId, externalId),
        ),
      });
      if (!existing) {
        return NextResponse.json({ error: "Empleado no encontrado" }, { status: 404 });
      }
      await db
        .update(mirroredEmployees)
        .set({
          role:
            patch.role !== undefined || patch.rol !== undefined
              ? asNullableString(patch.role ?? patch.rol)
              : existing.role,
          updatedAt: now,
        })
        .where(eq(mirroredEmployees.id, existing.id));
      return NextResponse.json({
        ok: true,
        mode: "local",
        resource: "employees",
        localOnly: true,
      });
    }

    return NextResponse.json(
      { error: `Recurso no editable localmente: ${resource}` },
      { status: 400 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error local";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

/**
 * Local-only soft-delete: sets deleted_at on the mirror row. Does not call Loyverse.
 * DELETE body { resource, externalId }
 */
export async function DELETE(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (
    !sessionHasPermission(session, PERMISSIONS.DATA_MANAGE) &&
    !sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE)
  ) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }

  const tenantId = resolveDataTenantId(session.tenantId);
  const body = (await req.json().catch(() => null)) as {
    resource?: string;
    externalId?: string;
  } | null;
  const resource = body?.resource?.trim() || "";
  const externalId = body?.externalId?.trim() || "";
  if (!resource || !externalId) {
    return NextResponse.json(
      { error: "resource y externalId son requeridos" },
      { status: 400 },
    );
  }

  const db = getDb();
  const now = new Date();
  const soft = { deletedAt: now, updatedAt: now };

  try {
    async function softDeleteRow(
      find: () => Promise<{ id: string } | undefined>,
      updateById: (id: string) => Promise<unknown>,
    ) {
      const existing = await find();
      if (!existing) {
        return NextResponse.json({ error: "No encontrado" }, { status: 404 });
      }
      await updateById(existing.id);
      return NextResponse.json({
        ok: true,
        mode: "local",
        resource,
        softDeleted: true,
      });
    }

    if (resource === "items") {
      return softDeleteRow(
        () =>
          db.query.mirroredItems.findFirst({
            where: and(
              eq(mirroredItems.tenantId, tenantId),
              eq(mirroredItems.externalId, externalId),
            ),
          }),
        (id) =>
          db.update(mirroredItems).set(soft).where(eq(mirroredItems.id, id)),
      );
    }
    if (resource === "categories") {
      return softDeleteRow(
        () =>
          db.query.mirroredCategories.findFirst({
            where: and(
              eq(mirroredCategories.tenantId, tenantId),
              eq(mirroredCategories.externalId, externalId),
            ),
          }),
        (id) =>
          db
            .update(mirroredCategories)
            .set(soft)
            .where(eq(mirroredCategories.id, id)),
      );
    }
    if (resource === "customers") {
      return softDeleteRow(
        () =>
          db.query.mirroredCustomers.findFirst({
            where: and(
              eq(mirroredCustomers.tenantId, tenantId),
              eq(mirroredCustomers.externalId, externalId),
            ),
          }),
        (id) =>
          db
            .update(mirroredCustomers)
            .set(soft)
            .where(eq(mirroredCustomers.id, id)),
      );
    }
    if (resource === "suppliers") {
      return softDeleteRow(
        () =>
          db.query.mirroredSuppliers.findFirst({
            where: and(
              eq(mirroredSuppliers.tenantId, tenantId),
              eq(mirroredSuppliers.externalId, externalId),
            ),
          }),
        (id) =>
          db
            .update(mirroredSuppliers)
            .set(soft)
            .where(eq(mirroredSuppliers.id, id)),
      );
    }
    if (resource === "discounts") {
      return softDeleteRow(
        () =>
          db.query.mirroredDiscounts.findFirst({
            where: and(
              eq(mirroredDiscounts.tenantId, tenantId),
              eq(mirroredDiscounts.externalId, externalId),
            ),
          }),
        (id) =>
          db
            .update(mirroredDiscounts)
            .set(soft)
            .where(eq(mirroredDiscounts.id, id)),
      );
    }
    if (resource === "modifiers") {
      return softDeleteRow(
        () =>
          db.query.mirroredModifiers.findFirst({
            where: and(
              eq(mirroredModifiers.tenantId, tenantId),
              eq(mirroredModifiers.externalId, externalId),
            ),
          }),
        (id) =>
          db
            .update(mirroredModifiers)
            .set(soft)
            .where(eq(mirroredModifiers.id, id)),
      );
    }
    if (resource === "taxes") {
      return softDeleteRow(
        () =>
          db.query.mirroredTaxes.findFirst({
            where: and(
              eq(mirroredTaxes.tenantId, tenantId),
              eq(mirroredTaxes.externalId, externalId),
            ),
          }),
        (id) =>
          db.update(mirroredTaxes).set(soft).where(eq(mirroredTaxes.id, id)),
      );
    }
    if (resource === "pos_devices") {
      return softDeleteRow(
        () =>
          db.query.mirroredPosDevices.findFirst({
            where: and(
              eq(mirroredPosDevices.tenantId, tenantId),
              eq(mirroredPosDevices.externalId, externalId),
            ),
          }),
        (id) =>
          db
            .update(mirroredPosDevices)
            .set(soft)
            .where(eq(mirroredPosDevices.id, id)),
      );
    }

    // BO docs: hard-delete local mirror only (no Loyverse write).
    if (
      resource === "purchase_orders" ||
      resource === "stock_adjustments" ||
      resource === "inventory_counts"
    ) {
      const result =
        resource === "purchase_orders"
          ? await deleteLocalPurchaseOrder({ tenantId, externalId })
          : resource === "stock_adjustments"
            ? await deleteLocalStockAdjustment({ tenantId, externalId })
            : await deleteLocalInventoryCount({ tenantId, externalId });
      if (!result.ok) {
        return NextResponse.json({ error: result.message }, { status: 404 });
      }
      return NextResponse.json({
        ok: true,
        mode: "local",
        resource,
        hardDeleted: true,
        message: result.message,
      });
    }

    return NextResponse.json(
      { error: `Recurso no admite soft-delete local: ${resource}` },
      { status: 400 },
    );
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error local";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
