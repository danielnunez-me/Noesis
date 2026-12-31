import { NextRequest, NextResponse } from "next/server";
import { getAppSession } from "@/lib/auth/session";
import { isLoyversePatConfigured } from "@/lib/env";
import {
  deleteLoyverseResource,
  writeLoyverseResource,
} from "@/modules/sync/loyverse-write";

/**
 * Explicit Loyverse write-back (official POST/DELETE only).
 * Never used by chat tools — Settings / sync paths only.
 */
export async function POST(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (!isLoyversePatConfigured()) {
    return NextResponse.json(
      {
        error:
          "Write-back demo requiere LOYVERSE_ACCESS_TOKEN (PAT) o OAuth WRITE scopes en producción.",
      },
      { status: 503 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    action?: "upsert" | "delete";
    resource?: string;
    payload?: Record<string, unknown>;
    externalId?: string;
  } | null;

  const action = body?.action ?? "upsert";
  const resource = body?.resource?.trim();
  if (!resource) {
    return NextResponse.json({ error: "resource requerido" }, { status: 400 });
  }

  try {
    if (action === "delete") {
      const externalId = body?.externalId?.trim();
      if (!externalId) {
        return NextResponse.json(
          { error: "externalId requerido para delete" },
          { status: 400 },
        );
      }
      const result = await deleteLoyverseResource({ resource, externalId });
      return NextResponse.json(result);
    }

    if (!body?.payload || typeof body.payload !== "object") {
      return NextResponse.json(
        { error: "payload requerido para upsert" },
        { status: 400 },
      );
    }
    const result = await writeLoyverseResource({
      resource,
      payload: body.payload,
    });
    return NextResponse.json(result);
  } catch (err) {
    const message = err instanceof Error ? err.message : "write failed";
    return NextResponse.json({ ok: false, error: message }, { status: 502 });
  }
}

export async function GET() {
  return NextResponse.json({
    ok: true,
    usage:
      'POST { action: "upsert"|"delete", resource, payload?, externalId? } — endpoints oficiales Loyverse solamente.',
  });
}
