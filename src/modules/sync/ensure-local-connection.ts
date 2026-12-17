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

/** Stable local IDs for PAT-driven VM/demo tenancy (1 tenant = 1 business). */
export const LOCAL_TENANT_ID = "tenant_local_pat";
export const LOCAL_CONNECTION_ID = "pos_local_loyverse_pat";
export const LOCAL_BUSINESS_ID = "biz_local_pat";

async function ensureLocalTenantShell(params: {
  name: string;
  slug: string;
  scopes: string[];
  accessTokenEnc?: string | null;
}): Promise<{ tenantId: string; connectionId: string }> {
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

  const existingConn = await db.query.posConnections.findFirst({
    where: eq(posConnections.id, LOCAL_CONNECTION_ID),
  });
  if (!existingConn) {
    await db.insert(posConnections).values({
      id: LOCAL_CONNECTION_ID,
      tenantId: LOCAL_TENANT_ID,
      provider: "loyverse",
      status: "connected",
      accessTokenEnc: params.accessTokenEnc ?? null,
      scopes: params.scopes,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    await db
      .update(posConnections)
      .set({
        ...(params.accessTokenEnc !== undefined
          ? { accessTokenEnc: params.accessTokenEnc }
          : {}),
        status: "connected",
        scopes: params.scopes,
        updatedAt: now,
        lastError: null,
      })
      .where(eq(posConnections.id, LOCAL_CONNECTION_ID));
  }

  return { tenantId: LOCAL_TENANT_ID, connectionId: LOCAL_CONNECTION_ID };
}

/**
 * Ensure a local tenant + Loyverse connection exist for PAT sync.
 * Tokens stored encrypted; never returned to the browser.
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

  return ensureLocalTenantShell({
    name: "Negocio local (PAT)",
    slug: "local-pat",
    scopes: ["pat"],
    accessTokenEnc: encryptToken(token),
  });
}

/**
 * Local tenant shell for Back Office sync (r.loyverse.com email/password).
 * Prefers PAT connection when available; otherwise creates a BO-only row
 * (no Open API token — BO session uses LOYVERSE_EMAIL / LOYVERSE_PASSWORD).
 */
export async function ensureLocalBackofficeConnection(): Promise<{
  tenantId: string;
  connectionId: string;
}> {
  if (isLoyversePatConfigured()) {
    return ensureLocalPatConnection();
  }
  if (!isLoyverseBackofficeConfigured()) {
    throw new Error(
      "Configura LOYVERSE_EMAIL / LOYVERSE_PASSWORD (o LOYVERSE_ACCESS_TOKEN) para sincronizar Back Office.",
    );
  }
  return ensureLocalTenantShell({
    name: "Negocio local (Back Office)",
    slug: "local-bo",
    scopes: ["backoffice"],
    accessTokenEnc: null,
  });
}
