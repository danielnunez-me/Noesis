import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { tenantSettings } from "@/lib/db/schema";

export const TENANT_SETTING_KEYS = {
  AI_GEMINI_MODEL: "ai.gemini.model",
  MESSAGING_NOTES: "messaging.notes",
} as const;

export async function getTenantSetting(
  tenantId: string,
  key: string,
): Promise<unknown | null> {
  const db = getDb();
  const row = await db.query.tenantSettings.findFirst({
    where: and(
      eq(tenantSettings.tenantId, tenantId),
      eq(tenantSettings.key, key),
    ),
  });
  return row ? row.value : null;
}

export async function upsertTenantSetting(params: {
  tenantId: string;
  key: string;
  value: Record<string, unknown> | string | number | boolean | null;
}): Promise<void> {
  const db = getDb();
  const now = new Date();
  const existing = await db.query.tenantSettings.findFirst({
    where: and(
      eq(tenantSettings.tenantId, params.tenantId),
      eq(tenantSettings.key, params.key),
    ),
  });
  if (existing) {
    await db
      .update(tenantSettings)
      .set({ value: params.value, updatedAt: now })
      .where(eq(tenantSettings.id, existing.id));
    return;
  }
  await db.insert(tenantSettings).values({
    id: `ts_${randomUUID().slice(0, 12)}`,
    tenantId: params.tenantId,
    key: params.key,
    value: params.value,
    createdAt: now,
    updatedAt: now,
  });
}
