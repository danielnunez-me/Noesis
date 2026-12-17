import { NextRequest, NextResponse } from "next/server";
import { isLoyverseBackofficeConfigured } from "@/lib/env";
import { ensureLocalBackofficeConnection } from "@/modules/sync/ensure-local-connection";
import {
  pullLoyverseBackoffice,
  type BoSyncResource,
} from "@/modules/sync/loyverse-backoffice";
import { getBoSessionInfo } from "@/modules/integrations/loyverse/backoffice";

const ALL: BoSyncResource[] = [
  "purchase_orders",
  "stock_adjustments",
  "inventory_counts",
  "timecards",
  "timeclock",
];

function parseResources(raw: string | null): BoSyncResource[] | undefined {
  if (!raw) return undefined;
  const allowed = new Set<string>(ALL);
  const list = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is BoSyncResource => allowed.has(s));
  return list.length ? list : undefined;
}

/**
 * Sync Loyverse Back Office (r.loyverse.com) → Postgres mirrors.
 * Requires LOYVERSE_EMAIL + LOYVERSE_PASSWORD (never logged).
 */
export async function POST(req: NextRequest) {
  if (!isLoyverseBackofficeConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        message:
          "Faltan LOYVERSE_EMAIL / LOYVERSE_PASSWORD. Configúralos en secretos o .env (nunca en el chat).",
        session: getBoSessionInfo(),
      },
      { status: 503 },
    );
  }

  const url = new URL(req.url);
  const resources = parseResources(url.searchParams.get("resources"));
  const enrichDetails = url.searchParams.get("enrich") !== "0";
  const forceFull =
    url.searchParams.get("force") === "1" ||
    url.searchParams.get("full") === "1";
  // Default resume=true so re-clicks stay fluid (same as turnos/recibos).
  const resume =
    url.searchParams.get("resume") === "0" || forceFull ? false : true;

  try {
    const { tenantId, connectionId } = await ensureLocalBackofficeConnection();
    const result = await pullLoyverseBackoffice({
      tenantId,
      connectionId,
      resources,
      enrichDetails,
      resume,
      forceFull,
    });
    return NextResponse.json({
      ok: result.ok,
      tenantId,
      connectionId,
      resumed: result.resumed,
      forceFull: result.forceFull,
      stats: result.stats,
      message: result.message,
      session: getBoSessionInfo(),
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "backoffice sync failed";
    return NextResponse.json(
      { ok: false, message: detail, session: getBoSessionInfo() },
      { status: 502 },
    );
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    usage:
      "POST /api/integrations/loyverse/backoffice/sync?resources=purchase_orders,stock_adjustments,inventory_counts,timecards,timeclock&resume=1|0&force=1",
    notes:
      "Default resumes from sync_cursors / mirror max and skips unchanged rows. Pass force=1 for full re-sync + re-enrich.",
    session: getBoSessionInfo(),
    configured: isLoyverseBackofficeConfigured(),
  });
}
