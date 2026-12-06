import { NextResponse } from "next/server";
import {
  getLoyverseAccessTokenForLocal,
  isLoyverseConfigured,
  isLoyversePatConfigured,
} from "@/lib/env";
import { loyverseConnector } from "@/modules/integrations/loyverse";

/**
 * Local/dev smoke: if LOYVERSE_ACCESS_TOKEN (PAT / Ficha de Acceso) is set,
 * call official GET /merchant/ with Bearer. Never returns the token.
 * Production multi-merchant path remains OAuth (CLIENT_ID/SECRET).
 */
export async function GET() {
  const oauthReady = isLoyverseConfigured();
  const patReady = isLoyversePatConfigured();
  const token = getLoyverseAccessTokenForLocal();

  if (!token) {
    return NextResponse.json({
      ok: false,
      mode: null,
      oauthReady,
      patReady: false,
      message:
        "Sin token local. Para prueba en VM: LOYVERSE_ACCESS_TOKEN (PAT). Para producción: OAuth LOYVERSE_CLIENT_ID + LOYVERSE_CLIENT_SECRET.",
    });
  }

  try {
    const merchant = await loyverseConnector.pullMerchant(token);
    const name =
      merchant &&
      typeof merchant === "object" &&
      "business_name" in merchant &&
      typeof (merchant as { business_name?: unknown }).business_name === "string"
        ? (merchant as { business_name: string }).business_name
        : merchant &&
            typeof merchant === "object" &&
            "name" in merchant &&
            typeof (merchant as { name?: unknown }).name === "string"
          ? (merchant as { name: string }).name
          : null;

    return NextResponse.json({
      ok: true,
      mode: "pat" as const,
      oauthReady,
      patReady,
      merchantOk: true,
      businessName: name,
      message:
        "PAT local OK (Bearer → GET /merchant/). OAuth multi-comercio sigue pendiente para Coolify.",
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "error desconocido";
    return NextResponse.json(
      {
        ok: false,
        mode: "pat" as const,
        oauthReady,
        patReady,
        merchantOk: false,
        message: `Fallo al consultar Loyverse con PAT: ${detail}`,
      },
      { status: 502 },
    );
  }
}
