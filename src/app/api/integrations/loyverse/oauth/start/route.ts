import { NextResponse } from "next/server";
import { randomBytes } from "node:crypto";
import { env, isLoyverseConfigured } from "@/lib/env";
import { loyverseConnector } from "@/modules/integrations/loyverse";

/**
 * Start Loyverse OAuth (authorization code).
 * Requires session + tenant in a later pass; Phase-1 stub issues state cookie.
 */
export async function GET() {
  if (!isLoyverseConfigured()) {
    return NextResponse.json(
      {
        error: "Loyverse no configurado",
        message:
          "Define LOYVERSE_CLIENT_ID y LOYVERSE_CLIENT_SECRET. La app puede construir sin estas claves.",
      },
      { status: 503 },
    );
  }

  const state = randomBytes(24).toString("hex");
  const scopes = env.loyverse.scopes.split(/\s+/).filter(Boolean);
  const url = loyverseConnector.getAuthorizeUrl({
    state,
    redirectUri: env.loyverse.redirectUri,
    scopes,
  });

  const res = NextResponse.redirect(url);
  res.cookies.set("loyverse_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });
  return res;
}
