import { NextRequest, NextResponse } from "next/server";
import { getAppSession, sessionHasPermission, type AppSession } from "@/lib/auth/session";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import { parseAccountingConfig, type AccountingConfig } from "./config";

export function canUseAccounting(session: AppSession): boolean {
  return Boolean(session.tenantId) && sessionHasPermission(session, PERMISSIONS.REPORTS_EXPORT);
}

export function jsonError(error: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ error, ...extra }, { status, headers: { "Cache-Control": "no-store" } });
}

/** Auth, role and tenant gate shared by every accounting endpoint. */
export function accountingHandler(
  run: (ctx: { tenantId: string; config: AccountingConfig; body: Record<string, unknown> }) => Promise<Response>,
) {
  return async (req: NextRequest): Promise<Response> => {
    const session = await getAppSession();
    if (!session) return jsonError("No autenticado", 401);
    if (!canUseAccounting(session)) {
      return jsonError("Tu rol no tiene permiso para generar reportes contables.", 403);
    }
    const body = (await req.json().catch(() => null)) as unknown;
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return jsonError("Configuración del reporte inválida.", 400);
    }
    const record = body as Record<string, unknown>;
    // The tenant always comes from the session.
    if (record.tenantId != null && record.tenantId !== session.tenantId) {
      return jsonError("No tienes acceso a los datos de ese negocio.", 403);
    }
    const parsed = parseAccountingConfig(record);
    if ("error" in parsed) return jsonError(parsed.error, 400);
    try {
      return await run({ tenantId: session.tenantId, config: parsed.config, body: record });
    } catch (err) {
      console.error("[contabilidad]", err);
      return jsonError("No se pudo generar el reporte. Inténtalo de nuevo.", 500);
    }
  };
}
