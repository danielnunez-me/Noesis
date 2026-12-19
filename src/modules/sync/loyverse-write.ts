import { and, eq } from "drizzle-orm";
import { createHash, randomUUID } from "node:crypto";
import { getDb } from "@/lib/db/client";
import {
  mirroredCategories,
  mirroredCustomers,
  mirroredDiscounts,
  mirroredInventoryLevels,
  mirroredItems,
  mirroredModifiers,
  mirroredPosDevices,
  mirroredSuppliers,
  mirroredTaxes,
  mirroredVariants,
  posConnections,
} from "@/lib/db/schema";
import { decryptToken } from "@/lib/crypto/tokens";
import {
  LOYVERSE_DELETABLE,
  LOYVERSE_PATHS,
  LOYVERSE_WRITABLE_COLLECTIONS,
  loyverseConnector,
} from "@/modules/integrations/loyverse";
import { ensureLocalPatConnection } from "./ensure-local-connection";
import {
  asStringIdList,
  composeVariantName,
  isSoleDefaultVariantSet,
} from "./loyverse-item-shape";

type Writable = (typeof LOYVERSE_WRITABLE_COLLECTIONS)[number];
type Deletable = (typeof LOYVERSE_DELETABLE)[number];

const COLLECTION_PATH: Record<Writable, string> = {
  categories: LOYVERSE_PATHS.categories,
  customers: LOYVERSE_PATHS.customers,
  discounts: LOYVERSE_PATHS.discounts,
  items: LOYVERSE_PATHS.items,
  modifiers: LOYVERSE_PATHS.modifiers,
  suppliers: LOYVERSE_PATHS.suppliers,
  taxes: LOYVERSE_PATHS.taxes,
  variants: LOYVERSE_PATHS.variants,
  inventory: LOYVERSE_PATHS.inventory,
  pos_devices: LOYVERSE_PATHS.posDevices,
  receipts: LOYVERSE_PATHS.receipts,
  webhooks: LOYVERSE_PATHS.webhooks,
};

function stableId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

function asString(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function asDate(v: unknown): Date | null {
  if (typeof v !== "string" || !v) return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function isWritable(v: string): v is Writable {
  return (LOYVERSE_WRITABLE_COLLECTIONS as readonly string[]).includes(v);
}

function isDeletable(v: string): v is Deletable {
  return (LOYVERSE_DELETABLE as readonly string[]).includes(v);
}

async function connectionToken(connectionId: string): Promise<{
  tenantId: string;
  accessToken: string;
}> {
  const db = getDb();
  const conn = await db.query.posConnections.findFirst({
    where: eq(posConnections.id, connectionId),
  });
  if (!conn?.accessTokenEnc) {
    throw new Error("Conexión POS sin token.");
  }
  return {
    tenantId: conn.tenantId,
    accessToken: decryptToken(conn.accessTokenEnc),
  };
}

/**
 * Upsert a mutable Loyverse resource via official POST, then refresh the mirror row.
 * Chat never calls this — only explicit write / Settings actions.
 */
export async function writeLoyverseResource(params: {
  resource: string;
  payload: Record<string, unknown>;
  connectionId?: string;
}): Promise<{ ok: true; resource: string; remote: unknown; mirrorId?: string }> {
  if (!isWritable(params.resource)) {
    throw new Error(
      `Recurso no escribible vía API oficial: ${params.resource}`,
    );
  }
  const { connectionId } =
    params.connectionId != null
      ? { connectionId: params.connectionId }
      : await ensureLocalPatConnection();
  const { tenantId, accessToken } = await connectionToken(connectionId);
  const path = COLLECTION_PATH[params.resource];
  const remote = (await loyverseConnector.apiPost(
    path,
    accessToken,
    params.payload,
  )) as Record<string, unknown>;

  // Inventory POST returns { inventory_levels: [...] } without a top-level id.
  if (params.resource === "inventory") {
    await upsertInventoryLevelsFromRemote({
      tenantId,
      connectionId,
      remote,
    });
    return { ok: true, resource: params.resource, remote };
  }

  const mirrorId = await upsertMirrorFromRemote({
    tenantId,
    connectionId,
    resource: params.resource,
    remote,
  });

  return { ok: true, resource: params.resource, remote, mirrorId };
}

/**
 * Soft-delete via official DELETE /{resource}/{id}, then mark deleted_at in mirror.
 */
export async function deleteLoyverseResource(params: {
  resource: string;
  externalId: string;
  connectionId?: string;
}): Promise<{ ok: true; resource: string; remote: unknown }> {
  if (!isDeletable(params.resource)) {
    throw new Error(
      `Recurso no admite DELETE oficial: ${params.resource}`,
    );
  }
  const { connectionId } =
    params.connectionId != null
      ? { connectionId: params.connectionId }
      : await ensureLocalPatConnection();
  const { tenantId, accessToken } = await connectionToken(connectionId);
  const collection = COLLECTION_PATH[params.resource as Writable];
  const path = `${collection.replace(/\/$/, "")}/${params.externalId}`;
  const remote = await loyverseConnector.apiDelete(path, accessToken);

  await markMirrorDeleted({
    tenantId,
    resource: params.resource,
    externalId: params.externalId,
    remote: (remote && typeof remote === "object"
      ? (remote as Record<string, unknown>)
      : null) ?? { id: params.externalId, deleted_at: new Date().toISOString() },
  });

  return { ok: true, resource: params.resource, remote };
}

async function upsertInventoryLevelsFromRemote(params: {
  tenantId: string;
  connectionId: string;
  remote: Record<string, unknown>;
}) {
  const db = getDb();
  const now = new Date();
  const levels = Array.isArray(params.remote.inventory_levels)
    ? (params.remote.inventory_levels as Record<string, unknown>[])
    : [];
  for (const level of levels) {
    const variantExternalId =
      asString(level.variant_id) ?? asString(level.variantId);
    const storeExternalId =
      asString(level.store_id) ?? asString(level.storeId);
    if (!variantExternalId || !storeExternalId) continue;
    const inStock =
      typeof level.in_stock === "number"
        ? Math.trunc(level.in_stock)
        : typeof level.stock_after === "number"
          ? Math.trunc(level.stock_after)
          : null;
    const existing = await db.query.mirroredInventoryLevels.findFirst({
      where: and(
        eq(mirroredInventoryLevels.tenantId, params.tenantId),
        eq(mirroredInventoryLevels.variantExternalId, variantExternalId),
        eq(mirroredInventoryLevels.storeExternalId, storeExternalId),
      ),
    });
    if (!existing) {
      await db.insert(mirroredInventoryLevels).values({
        id: randomUUID(),
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        variantExternalId,
        storeExternalId,
        inStock,
        raw: level,
        updatedAt: now,
      });
    } else {
      await db
        .update(mirroredInventoryLevels)
        .set({ inStock, raw: level, updatedAt: now })
        .where(eq(mirroredInventoryLevels.id, existing.id));
    }
  }
}

async function upsertMirrorFromRemote(params: {
  tenantId: string;
  connectionId: string;
  resource: string;
  remote: Record<string, unknown>;
}): Promise<string | undefined> {
  const db = getDb();
  const ext = asString(params.remote.id);
  if (!ext) return undefined;
  const now = new Date();

  if (params.resource === "discounts") {
    const id = stableId("discount", params.tenantId, ext);
    const payload = {
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      externalId: ext,
      name: asString(params.remote.name) ?? undefined,
      type: asString(params.remote.type) ?? undefined,
      discountAmount:
        typeof params.remote.discount_amount === "number"
          ? String(params.remote.discount_amount)
          : undefined,
      discountPercent:
        typeof params.remote.discount_percent === "number"
          ? String(params.remote.discount_percent)
          : undefined,
      restrictedAccess:
        typeof params.remote.restricted_access === "boolean"
          ? params.remote.restricted_access
          : undefined,
      storeExternalIds: Array.isArray(params.remote.stores)
        ? (params.remote.stores as string[])
        : [],
      deletedAt: asDate(params.remote.deleted_at),
      raw: params.remote,
      updatedAt: now,
    };
    const existing = await db.query.mirroredDiscounts.findFirst({
      where: and(
        eq(mirroredDiscounts.tenantId, params.tenantId),
        eq(mirroredDiscounts.externalId, ext),
      ),
    });
    if (!existing) {
      await db.insert(mirroredDiscounts).values({
        id,
        ...payload,
        createdAt: now,
      });
    } else {
      await db
        .update(mirroredDiscounts)
        .set(payload)
        .where(eq(mirroredDiscounts.id, existing.id));
    }
    return id;
  }

  if (params.resource === "categories") {
    const id = stableId("cat", params.tenantId, ext);
    const payload = {
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      externalId: ext,
      name: asString(params.remote.name) ?? undefined,
      color: asString(params.remote.color) ?? undefined,
      deletedAt: asDate(params.remote.deleted_at),
      raw: params.remote,
      updatedAt: now,
    };
    const existing = await db.query.mirroredCategories.findFirst({
      where: and(
        eq(mirroredCategories.tenantId, params.tenantId),
        eq(mirroredCategories.externalId, ext),
      ),
    });
    if (!existing) {
      await db.insert(mirroredCategories).values({ id, ...payload, createdAt: now });
    } else {
      await db
        .update(mirroredCategories)
        .set(payload)
        .where(eq(mirroredCategories.id, existing.id));
    }
    return id;
  }

  if (params.resource === "customers") {
    const id = stableId("cust", params.tenantId, ext);
    const payload = {
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      externalId: ext,
      name: asString(params.remote.name) ?? undefined,
      email: asString(params.remote.email) ?? undefined,
      phoneNumber: asString(params.remote.phone_number) ?? undefined,
      address: asString(params.remote.address) ?? undefined,
      city: asString(params.remote.city) ?? undefined,
      region: asString(params.remote.region) ?? undefined,
      postalCode: asString(params.remote.postal_code) ?? undefined,
      countryCode: asString(params.remote.country_code) ?? undefined,
      customerCode: asString(params.remote.customer_code) ?? undefined,
      note: asString(params.remote.note) ?? undefined,
      firstVisit: asDate(params.remote.first_visit),
      lastVisit: asDate(params.remote.last_visit),
      totalVisits:
        typeof params.remote.total_visits === "number"
          ? Math.trunc(params.remote.total_visits)
          : undefined,
      totalSpent:
        typeof params.remote.total_spent === "number"
          ? String(params.remote.total_spent)
          : asString(params.remote.total_spent) ?? undefined,
      totalPoints:
        typeof params.remote.total_points === "number"
          ? String(params.remote.total_points)
          : asString(params.remote.total_points) ?? undefined,
      deletedAt: asDate(params.remote.deleted_at),
      permanentDeletionAt: asDate(params.remote.permanent_deletion_at),
      raw: params.remote,
      updatedAt: now,
    };
    const existing = await db.query.mirroredCustomers.findFirst({
      where: and(
        eq(mirroredCustomers.tenantId, params.tenantId),
        eq(mirroredCustomers.externalId, ext),
      ),
    });
    if (!existing) {
      await db.insert(mirroredCustomers).values({ id, ...payload, createdAt: now });
    } else {
      await db
        .update(mirroredCustomers)
        .set(payload)
        .where(eq(mirroredCustomers.id, existing.id));
    }
    return id;
  }

  if (params.resource === "items") {
    const id = stableId("item", params.tenantId, ext);
    const name =
      asString(params.remote.item_name) ?? asString(params.remote.name);
    const variants = Array.isArray(params.remote.variants)
      ? (params.remote.variants as Record<string, unknown>[])
      : [];
    const shapedVariants = variants.map((v) => ({
      option1Value: asString(v.option1_value),
      option2Value: asString(v.option2_value),
      option3Value: asString(v.option3_value),
      sku: asString(v.sku),
      barcode: asString(v.barcode),
      price:
        typeof v.default_price === "number"
          ? String(v.default_price)
          : typeof v.price === "number"
            ? String(v.price)
            : asString(v.default_price) ?? asString(v.price),
      cost:
        typeof v.cost === "number" ? String(v.cost) : asString(v.cost),
    }));
    const soleDefault = isSoleDefaultVariantSet(shapedVariants);
    const sole = soleDefault ? shapedVariants[0] : null;
    const payload = {
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      externalId: ext,
      name: name ?? undefined,
      description: asString(params.remote.description) ?? undefined,
      categoryExternalId: asString(params.remote.category_id) ?? undefined,
      trackStock:
        typeof params.remote.track_stock === "boolean"
          ? params.remote.track_stock
          : undefined,
      sku: sole?.sku ?? null,
      barcode: sole?.barcode ?? null,
      price: sole?.price ?? null,
      cost: sole?.cost ?? null,
      option1Name: asString(params.remote.option1_name) ?? null,
      option2Name: asString(params.remote.option2_name) ?? null,
      option3Name: asString(params.remote.option3_name) ?? null,
      taxExternalIds: asStringIdList(params.remote.tax_ids),
      modifierExternalIds: asStringIdList(params.remote.modifier_ids),
      deletedAt: asDate(params.remote.deleted_at),
      raw: params.remote,
      updatedAt: now,
    };
    const existing = await db.query.mirroredItems.findFirst({
      where: and(
        eq(mirroredItems.tenantId, params.tenantId),
        eq(mirroredItems.externalId, ext),
      ),
    });
    if (!existing) {
      await db.insert(mirroredItems).values({ id, ...payload, createdAt: now });
    } else {
      await db
        .update(mirroredItems)
        .set(payload)
        .where(eq(mirroredItems.id, existing.id));
    }

    // Mirror nested variants from the official POST /items response.
    for (const v of variants) {
      const vExt = asString(v.variant_id) ?? asString(v.id);
      if (!vExt) continue;
      const option1Value = asString(v.option1_value);
      const option2Value = asString(v.option2_value);
      const option3Value = asString(v.option3_value);
      const sku = asString(v.sku);
      const vPayload = {
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        externalId: vExt,
        itemExternalId: ext,
        name: composeVariantName(name, {
          option1Value,
          option2Value,
          option3Value,
          sku,
        }),
        sku,
        barcode: asString(v.barcode),
        price:
          typeof v.default_price === "number"
            ? String(v.default_price)
            : asString(v.default_price),
        cost: typeof v.cost === "number" ? String(v.cost) : asString(v.cost),
        option1Value,
        option2Value,
        option3Value,
        deletedAt: asDate(v.deleted_at),
        raw: v,
        updatedAt: now,
      };
      const vExisting = await db.query.mirroredVariants.findFirst({
        where: and(
          eq(mirroredVariants.tenantId, params.tenantId),
          eq(mirroredVariants.externalId, vExt),
        ),
      });
      if (!vExisting) {
        await db.insert(mirroredVariants).values({
          id: stableId("variant", params.tenantId, vExt),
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

    return id;
  }

  if (params.resource === "modifiers") {
    const id = stableId("mod", params.tenantId, ext);
    const payload = {
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      externalId: ext,
      name: asString(params.remote.name) ?? undefined,
      position:
        typeof params.remote.position === "number"
          ? params.remote.position
          : undefined,
      storeExternalIds: Array.isArray(params.remote.stores)
        ? (params.remote.stores as string[])
        : [],
      deletedAt: asDate(params.remote.deleted_at),
      raw: params.remote,
      updatedAt: now,
    };
    const existing = await db.query.mirroredModifiers.findFirst({
      where: and(
        eq(mirroredModifiers.tenantId, params.tenantId),
        eq(mirroredModifiers.externalId, ext),
      ),
    });
    if (!existing) {
      await db.insert(mirroredModifiers).values({ id, ...payload, createdAt: now });
    } else {
      await db
        .update(mirroredModifiers)
        .set(payload)
        .where(eq(mirroredModifiers.id, existing.id));
    }
    return id;
  }

  if (params.resource === "suppliers") {
    const id = stableId("sup", params.tenantId, ext);
    const payload = {
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      externalId: ext,
      name: asString(params.remote.name) ?? undefined,
      contact: asString(params.remote.contact) ?? undefined,
      email: asString(params.remote.email) ?? undefined,
      phoneNumber: asString(params.remote.phone_number) ?? undefined,
      website: asString(params.remote.website) ?? undefined,
      address1: asString(params.remote.address_1) ?? undefined,
      address2: asString(params.remote.address_2) ?? undefined,
      city: asString(params.remote.city) ?? undefined,
      region: asString(params.remote.region) ?? undefined,
      postalCode: asString(params.remote.postal_code) ?? undefined,
      countryCode: asString(params.remote.country_code) ?? undefined,
      note: asString(params.remote.note) ?? undefined,
      deletedAt: asDate(params.remote.deleted_at),
      raw: params.remote,
      updatedAt: now,
    };
    const existing = await db.query.mirroredSuppliers.findFirst({
      where: and(
        eq(mirroredSuppliers.tenantId, params.tenantId),
        eq(mirroredSuppliers.externalId, ext),
      ),
    });
    if (!existing) {
      await db.insert(mirroredSuppliers).values({ id, ...payload, createdAt: now });
    } else {
      await db
        .update(mirroredSuppliers)
        .set(payload)
        .where(eq(mirroredSuppliers.id, existing.id));
    }
    return id;
  }

  if (params.resource === "taxes") {
    const id = stableId("tax", params.tenantId, ext);
    const payload = {
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      externalId: ext,
      name: asString(params.remote.name) ?? undefined,
      type: asString(params.remote.type) ?? undefined,
      rate:
        typeof params.remote.value === "number"
          ? String(params.remote.value)
          : typeof params.remote.rate === "number"
            ? String(params.remote.rate)
            : undefined,
      deletedAt: asDate(params.remote.deleted_at),
      raw: params.remote,
      updatedAt: now,
    };
    const existing = await db.query.mirroredTaxes.findFirst({
      where: and(
        eq(mirroredTaxes.tenantId, params.tenantId),
        eq(mirroredTaxes.externalId, ext),
      ),
    });
    if (!existing) {
      await db.insert(mirroredTaxes).values({ id, ...payload, createdAt: now });
    } else {
      await db
        .update(mirroredTaxes)
        .set(payload)
        .where(eq(mirroredTaxes.id, existing.id));
    }
    return id;
  }

  if (params.resource === "variants") {
    const id = stableId("variant", params.tenantId, ext);
    const option1Value = asString(params.remote.option1_value) ?? undefined;
    const option2Value = asString(params.remote.option2_value) ?? undefined;
    const option3Value = asString(params.remote.option3_value) ?? undefined;
    const sku = asString(params.remote.sku) ?? undefined;
    const payload = {
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      externalId: ext,
      itemExternalId: asString(params.remote.item_id) ?? undefined,
      name: composeVariantName(null, {
        option1Value,
        option2Value,
        option3Value,
        sku,
      }),
      sku,
      barcode: asString(params.remote.barcode) ?? undefined,
      price:
        typeof params.remote.default_price === "number"
          ? String(params.remote.default_price)
          : undefined,
      cost:
        typeof params.remote.cost === "number"
          ? String(params.remote.cost)
          : undefined,
      option1Value,
      option2Value,
      option3Value,
      deletedAt: asDate(params.remote.deleted_at),
      raw: params.remote,
      updatedAt: now,
    };
    const existing = await db.query.mirroredVariants.findFirst({
      where: and(
        eq(mirroredVariants.tenantId, params.tenantId),
        eq(mirroredVariants.externalId, ext),
      ),
    });
    if (!existing) {
      await db.insert(mirroredVariants).values({ id, ...payload, createdAt: now });
    } else {
      await db
        .update(mirroredVariants)
        .set(payload)
        .where(eq(mirroredVariants.id, existing.id));
    }
    return id;
  }

  if (params.resource === "pos_devices") {
    const id = stableId("posdev", params.tenantId, ext);
    const payload = {
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      externalId: ext,
      name: asString(params.remote.name) ?? undefined,
      storeExternalId: asString(params.remote.store_id) ?? undefined,
      deletedAt: asDate(params.remote.deleted_at),
      raw: params.remote,
      updatedAt: now,
    };
    const existing = await db.query.mirroredPosDevices.findFirst({
      where: and(
        eq(mirroredPosDevices.tenantId, params.tenantId),
        eq(mirroredPosDevices.externalId, ext),
      ),
    });
    if (!existing) {
      await db.insert(mirroredPosDevices).values({ id, ...payload, createdAt: now });
    } else {
      await db
        .update(mirroredPosDevices)
        .set(payload)
        .where(eq(mirroredPosDevices.id, existing.id));
    }
    return id;
  }

  return undefined;
}

async function markMirrorDeleted(params: {
  tenantId: string;
  resource: string;
  externalId: string;
  remote: Record<string, unknown>;
}) {
  const db = getDb();
  const deletedAt = asDate(params.remote.deleted_at) ?? new Date();
  const now = new Date();
  const map = {
    categories: mirroredCategories,
    customers: mirroredCustomers,
    discounts: mirroredDiscounts,
    items: mirroredItems,
    modifiers: mirroredModifiers,
    suppliers: mirroredSuppliers,
    taxes: mirroredTaxes,
    variants: mirroredVariants,
    pos_devices: mirroredPosDevices,
  } as const;
  const table = map[params.resource as keyof typeof map];
  if (!table) return;
  await db
    .update(table)
    .set({ deletedAt, raw: params.remote, updatedAt: now })
    .where(
      and(
        eq(table.tenantId, params.tenantId),
        eq(table.externalId, params.externalId),
      ),
    );
}
