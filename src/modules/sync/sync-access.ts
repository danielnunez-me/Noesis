/** Access rules shared by every HTTP endpoint that starts a Loyverse sync. */
import { NextResponse, type NextRequest } from "next/server";
import { getAppSession, type AppSession } from "@/lib/auth/session";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import { PERMISSIONS } from "@/modules/rbac/permissions";

export type SyncSession = Pick<AppSession, "tenantId" | "roleKey" | "permissions">;
export type LoadSyncSession = () => Promise<SyncSession | null>;

export function canSync(session: SyncSession): boolean {
  return (
    session.permissions.includes(PERMISSIONS.POS_SYNC) ||
    session.roleKey === "owner" ||
    session.roleKey === "admin"
  );
}

export function syncDenied(status: 401 | 403, message: string) {
  return NextResponse.json(
    { ok: false, error: message, message },
    { status, headers: { "Cache-Control": "no-store" } },
  );
}

/** Runs `handler` only for a signed-in user allowed to sync, with their tenant. */
export function withSyncAccess(
  handler: (req: NextRequest, tenantId: string) => Promise<Response> | Response,
  loadSession: LoadSyncSession = getAppSession,
) {
  return async (req: NextRequest): Promise<Response> => {
    const session = await loadSession();
    if (!session) return syncDenied(401, "No autenticado");
    if (!canSync(session)) {
      return syncDenied(403, "Tu rol no tiene el permiso «Sincronizar POS».");
    }
    return handler(req, resolveDataTenantId(session.tenantId));
  };
}
