import { NextRequest, NextResponse } from "next/server";
import { isLoyverseBackofficeConfigured } from "@/lib/env";
import { ensureLocalBackofficeConnection } from "@/modules/sync/ensure-local-connection";
import { writeLoyverseBackoffice } from "@/modules/sync/loyverse-backoffice-write";
import type { BoResourceKind } from "@/modules/integrations/loyverse/backoffice";

const KINDS = new Set<BoResourceKind>([
  "purchase_orders",
  "stock_adjustments",
  "inventory_counts",
  "timecards",
]);

export async function POST(req: NextRequest) {
  if (!isLoyverseBackofficeConfigured()) {
    return NextResponse.json(
      {
        ok: false,
        message: "Faltan LOYVERSE_EMAIL / LOYVERSE_PASSWORD.",
      },
      { status: 503 },
    );
  }

  try {
    const body = (await req.json()) as {
      kind?: string;
      payload?: Record<string, unknown>;
    };
    const kind = body.kind as BoResourceKind | undefined;
    if (!kind || !KINDS.has(kind) || !body.payload) {
      return NextResponse.json(
        { ok: false, message: "kind/payload inválidos" },
        { status: 400 },
      );
    }
    const { tenantId, connectionId } = await ensureLocalBackofficeConnection();
    const result = await writeLoyverseBackoffice({
      tenantId,
      connectionId,
      kind,
      payload: body.payload,
    });
    return NextResponse.json(result, { status: result.ok ? 200 : 502 });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "write failed";
    return NextResponse.json({ ok: false, message: detail }, { status: 502 });
  }
}
