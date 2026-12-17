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

  try {
    const { tenantId, connectionId } = await ensureLocalBackofficeConnection();
    const result = await pullLoyverseBackoffice({
      tenantId,
      connectionId,
      resources,
      enrichDetails,
    });
    return NextResponse.json({
      ok: result.ok,
      tenantId,
      connectionId,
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
      "POST /api/integrations/loyverse/backoffice/sync?resources=purchase_orders,stock_adjustments,inventory_counts,timecards,timeclock",
    session: getBoSessionInfo(),
    configured: isLoyverseBackofficeConfigured(),
  });
}
