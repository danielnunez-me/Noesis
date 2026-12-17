import { NextRequest, NextResponse } from "next/server";
import { isLoyverseBackofficeConfigured } from "@/lib/env";
import { ensureLocalBackofficeConnection } from "@/modules/sync/ensure-local-connection";
import {
  deleteLocalPurchaseOrder,
  writeLoyverseBackoffice,
} from "@/modules/sync/loyverse-backoffice-write";
import type { BoResourceKind } from "@/modules/integrations/loyverse/backoffice";

const KINDS = new Set<BoResourceKind>([
  "purchase_orders",
  "stock_adjustments",
  "inventory_counts",
  "timecards",
]);

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      kind?: string;
      payload?: Record<string, unknown>;
      localOnly?: boolean;
      action?: "upsert" | "delete";
    };
    const kind = body.kind as BoResourceKind | undefined;
    if (!kind || !KINDS.has(kind)) {
      return NextResponse.json(
        { ok: false, message: "kind inválido" },
        { status: 400 },
      );
    }

    const { tenantId, connectionId } = await ensureLocalBackofficeConnection();

    // Purchase orders: local-only create/edit/delete (never Loyverse write).
    if (kind === "purchase_orders") {
      if (body.action === "delete") {
        const externalId = String(
          body.payload?.id ?? body.payload?.externalId ?? "",
        );
        if (!externalId) {
          return NextResponse.json(
            { ok: false, message: "id requerido para eliminar" },
            { status: 400 },
          );
        }
        const result = await deleteLocalPurchaseOrder({
          tenantId,
          externalId,
        });
        return NextResponse.json(result, { status: result.ok ? 200 : 404 });
      }
      if (!body.payload) {
        return NextResponse.json(
          { ok: false, message: "payload requerido" },
          { status: 400 },
        );
      }
      const result = await writeLoyverseBackoffice({
        tenantId,
        connectionId,
        kind,
        payload: body.payload,
        localOnly: true,
      });
      return NextResponse.json(result, { status: result.ok ? 200 : 400 });
    }

    if (!isLoyverseBackofficeConfigured()) {
      return NextResponse.json(
        {
          ok: false,
          message: "Faltan LOYVERSE_EMAIL / LOYVERSE_PASSWORD.",
        },
        { status: 503 },
      );
    }
    if (!body.payload) {
      return NextResponse.json(
        { ok: false, message: "payload requerido" },
        { status: 400 },
      );
    }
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
