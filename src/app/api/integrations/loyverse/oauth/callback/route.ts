import { NextRequest, NextResponse } from "next/server";
import { env, isLoyverseConfigured } from "@/lib/env";
import { encryptToken, loyverseConnector } from "@/modules/integrations/loyverse";

/**
 * OAuth callback stub.
 * Exchanges code → tokens, encrypts them (never returns tokens to client).
 * Persisting pos_connections requires authenticated tenant context (next slice).
 */
export async function GET(req: NextRequest) {
  if (!isLoyverseConfigured()) {
    return NextResponse.redirect(
      new URL("/settings/integraciones?error=loyverse_not_configured", env.appUrl),
    );
  }

  const code = req.nextUrl.searchParams.get("code");
  const state = req.nextUrl.searchParams.get("state");
  const cookieState = req.cookies.get("loyverse_oauth_state")?.value;

  if (!code || !state || !cookieState || state !== cookieState) {
    return NextResponse.redirect(
      new URL("/settings/integraciones?error=oauth_state", env.appUrl),
    );
  }

  try {
    const tokens = await loyverseConnector.exchangeCode({
      code,
      redirectUri: env.loyverse.redirectUri,
    });

    // Encrypt at rest — do not log or return plaintext tokens.
    const _accessEnc = encryptToken(tokens.accessToken);
    const _refreshEnc = tokens.refreshToken
      ? encryptToken(tokens.refreshToken)
      : null;
    void _accessEnc;
    void _refreshEnc;

    // TODO: upsert pos_connections for current tenant, enqueue backfill job.

    const res = NextResponse.redirect(
      new URL("/settings/integraciones?connected=pending_persist", env.appUrl),
    );
    res.cookies.delete("loyverse_oauth_state");
    return res;
  } catch (err) {
    console.error("[loyverse:oauth:callback]", err instanceof Error ? err.message : err);
    return NextResponse.redirect(
      new URL("/settings/integraciones?error=oauth_exchange", env.appUrl),
    );
  }
}
