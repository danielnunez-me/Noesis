import { NextRequest, NextResponse } from "next/server";
import { getAppSession, sessionHasPermission, type AppSession } from "@/lib/auth/session";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import { SyncStartError, getSyncOverview, startSync } from "@/modules/sync/sync-center";
import { syncErrorMessage } from "@/modules/sync/sync-run";
import { getSyncBlock } from "@/modules/sync/sync-summary";

export const dynamic = "force-dynamic";

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

const canSync = (s: AppSession) =>
  sessionHasPermission(s, PERMISSIONS.POS_SYNC) || s.roleKey === "owner" || s.roleKey === "admin";

export async function GET() {
  const session = await getAppSession();
  if (!session) return json({ error: "No autenticado" }, 401);
  try {
    return json(await getSyncOverview(resolveDataTenantId(session.tenantId), canSync(session)));
  } catch (err) {
    return json({ error: syncErrorMessage(err, "No se pudo cargar el estado") }, 500);
  }
}

export async function POST(req: NextRequest) {
  const session = await getAppSession();
  if (!session) return json({ error: "No autenticado" }, 401);
  if (!canSync(session)) {
    return json({ error: "Tu rol no tiene el permiso «Sincronizar POS»." }, 403);
  }
  const body = (await req.json().catch(() => null)) as
    | { block?: unknown; mode?: unknown; confirm?: unknown }
    | null;
  const block = getSyncBlock(body?.block);
  const mode = body?.mode;
  if (!block || (mode !== "incremental" && mode !== "full")) {
    return json({ error: "Solicitud de sincronización inválida." }, 400);
  }
  if (mode === "full" && body?.confirm !== true) {
    return json({ error: "Confirma el re-sync completo antes de ejecutarlo." }, 400);
  }
  try {
    const runId = await startSync(resolveDataTenantId(session.tenantId), block.id, mode);
    return json({ runId }, 202);
  } catch (err) {
    if (err instanceof SyncStartError) return json({ error: err.message }, err.status);
    return json({ error: syncErrorMessage(err) }, 500);
  }
}
