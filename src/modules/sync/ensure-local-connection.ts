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
  isLoyversePatConfigured,
} from "@/lib/env";

/** Stable local IDs for PAT-driven VM/demo tenancy (1 tenant = 1 business). */
export const LOCAL_TENANT_ID = "tenant_local_pat";
export const LOCAL_CONNECTION_ID = "pos_local_loyverse_pat";
export const LOCAL_BUSINESS_ID = "biz_local_pat";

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

  const db = getDb();
  const now = new Date();

  const existingTenant = await db.query.tenants.findFirst({
    where: eq(tenants.id, LOCAL_TENANT_ID),
  });
  if (!existingTenant) {
    await db.insert(tenants).values({
      id: LOCAL_TENANT_ID,
      name: "Negocio local (PAT)",
      slug: "local-pat",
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
      name: "Negocio local (PAT)",
      timezone: "America/Caracas",
      currency: "USD",
      createdAt: now,
      updatedAt: now,
    });
  }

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
        updatedAt: now,
        lastError: null,
      })
      .where(eq(posConnections.id, LOCAL_CONNECTION_ID));
  }

  return { tenantId: LOCAL_TENANT_ID, connectionId: LOCAL_CONNECTION_ID };
}
