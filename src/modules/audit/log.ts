import { randomUUID } from "node:crypto";
import { getDb } from "@/lib/db/client";
import { auditLogs } from "@/lib/db/schema";

export async function writeAuditLog(input: {
  tenantId: string;
  actorId?: string | null;
  action: string;
  entity?: string;
  meta?: Record<string, unknown>;
}) {
  const db = getDb();
  await db.insert(auditLogs).values({
    id: randomUUID(),
    tenantId: input.tenantId,
    actorId: input.actorId ?? null,
    action: input.action,
    entity: input.entity,
    meta: input.meta ?? {},
  });
}
