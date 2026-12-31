import { eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  businesses,
  posConnections,
  tenants,
} from "@/lib/db/schema";
import { encryptToken } from "@/lib/crypto/tokens";
import {
  getLoyverseAccessTokenForLocal,
  isLoyverseBackofficeConfigured,
  isLoyversePatConfigured,
} from "@/lib/env";

/**
 * Stable local IDs for VM/demo tenancy (1 tenant = 1 business).
 * Official Open API (PAT/OAuth) and Back Office (email/password) share the
 * tenant so Datos can show both mirror families, but use **separate**
 * pos_connections rows so BO sync never clears the Open API token.
 */
export const LOCAL_TENANT_ID = "tenant_local_pat";
export const LOCAL_BUSINESS_ID = "biz_local_pat";
/** Official Loyverse API (api.loyverse.com) — PAT / OAuth Bearer. */
export const LOCAL_CONNECTION_ID = "pos_local_loyverse_pat";
/** Back Office only (r.loyverse.com session) — no Open API token. */
export const LOCAL_BO_CONNECTION_ID = "pos_local_loyverse_bo";

async function ensureLocalTenantAndBusiness(params: {
  name: string;
  slug: string;
}): Promise<void> {
  const db = getDb();
  const now = new Date();

  const existingTenant = await db.query.tenants.findFirst({
    where: eq(tenants.id, LOCAL_TENANT_ID),
  });
  if (!existingTenant) {
    await db.insert(tenants).values({
      id: LOCAL_TENANT_ID,
      name: params.name,
      slug: params.slug,
      plan: "mvp",
      createdAt: now,
      updatedAt: now,
    });
  }

  const existingBiz = await db.query.businesses.findFirst({
    where: eq(businesses.id, LOCAL_BUSINESS_ID),
  });
  if (!existingBiz) {
    await db.insert(businesses).values({
      id: LOCAL_BUSINESS_ID,
      tenantId: LOCAL_TENANT_ID,
      name: params.name,
      timezone: "America/Caracas",
      currency: "USD",
      createdAt: now,
      updatedAt: now,
    });
  }
}

/**
 * Ensure a local tenant + Loyverse Open API connection (PAT).
 * Tokens stored encrypted; never returned to the browser.
 * Does not touch the Back Office connection row.
 */
export async function ensureLocalPatConnection(): Promise<{
  tenantId: string;
  connectionId: string;
}> {
  if (!isLoyversePatConfigured()) {
    throw new Error(
      "LOYVERSE_ACCESS_TOKEN no configurado (PAT / Ficha de Acceso).",
    );
  }
  const token = getLoyverseAccessTokenForLocal();
  if (!token) {
    throw new Error("LOYVERSE_ACCESS_TOKEN vacío.");
  }

  await ensureLocalTenantAndBusiness({
    name: "Negocio local (PAT)",
    slug: "local-pat",
  });

  const db = getDb();
  const now = new Date();
  const enc = encryptToken(token);

  const existingConn = await db.query.posConnections.findFirst({
    where: eq(posConnections.id, LOCAL_CONNECTION_ID),
  });
  if (!existingConn) {
    await db.insert(posConnections).values({
      id: LOCAL_CONNECTION_ID,
      tenantId: LOCAL_TENANT_ID,
      provider: "loyverse",
      status: "connected",
      accessTokenEnc: enc,
      scopes: ["pat"],
      createdAt: now,
      updatedAt: now,
    });
  } else {
    await db
      .update(posConnections)
      .set({
        accessTokenEnc: enc,
        status: "connected",
        scopes: ["pat"],
        updatedAt: now,
        lastError: null,
      })
      .where(eq(posConnections.id, LOCAL_CONNECTION_ID));
  }

  return { tenantId: LOCAL_TENANT_ID, connectionId: LOCAL_CONNECTION_ID };
}

/**
 * Local tenant + dedicated Back Office connection for r.loyverse.com sync.
 * Never writes/clears the Open API PAT connection (`LOCAL_CONNECTION_ID`).
 * BO auth uses LOYVERSE_EMAIL / LOYVERSE_PASSWORD in process env only.
 */
export async function ensureLocalBackofficeConnection(): Promise<{
  tenantId: string;
  connectionId: string;
}> {
  if (!isLoyverseBackofficeConfigured()) {
    throw new Error(
      "Configura LOYVERSE_EMAIL / LOYVERSE_PASSWORD para sincronizar Back Office.",
    );
  }

  await ensureLocalTenantAndBusiness({
    name: isLoyversePatConfigured()
      ? "Negocio local (PAT)"
      : "Negocio local (Back Office)",
    slug: isLoyversePatConfigured() ? "local-pat" : "local-bo",
  });

  const db = getDb();
  const now = new Date();

  const existingConn = await db.query.posConnections.findFirst({
    where: eq(posConnections.id, LOCAL_BO_CONNECTION_ID),
  });
  // Distinct provider key so (tenant_id, provider) unique index allows
  // Open API + Back Office rows on the same tenant.
  if (!existingConn) {
    await db.insert(posConnections).values({
      id: LOCAL_BO_CONNECTION_ID,
      tenantId: LOCAL_TENANT_ID,
      provider: "loyverse_bo",
      status: "connected",
      accessTokenEnc: null,
      scopes: ["backoffice"],
      createdAt: now,
      updatedAt: now,
    });
  } else {
    await db
      .update(posConnections)
      .set({
        provider: "loyverse_bo",
        status: "connected",
        scopes: ["backoffice"],
        // Never touch access_token_enc here — BO auth is env session only.
        updatedAt: now,
        lastError: null,
      })
      .where(eq(posConnections.id, LOCAL_BO_CONNECTION_ID));
  }

  return { tenantId: LOCAL_TENANT_ID, connectionId: LOCAL_BO_CONNECTION_ID };
}
