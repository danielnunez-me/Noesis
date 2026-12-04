import { NextRequest, NextResponse } from "next/server";
import { loyverseConnector } from "@/modules/integrations/loyverse";

/**
 * Loyverse webhook receiver stub.
 * Official: verify X-Loyverse-Signature (HMAC-SHA1 hex of raw body with client secret)
 * for webhooks created with OAuth2 tokens. Respond 2xx quickly; enqueue work.
 */
export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const signature = req.headers.get("x-loyverse-signature");

  const valid = loyverseConnector.verifyWebhook({
    rawBody,
    signatureHeader: signature,
  });

  if (!valid) {
    // In development without secrets, acknowledge without processing.
    if (!process.env.LOYVERSE_CLIENT_SECRET) {
      return NextResponse.json(
        { ok: false, message: "Webhook stub — client secret not configured" },
        { status: 503 },
      );
    }
    return NextResponse.json({ ok: false }, { status: 401 });
  }

  let payload: unknown = null;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: false, error: "invalid_json" }, { status: 400 });
  }

  // TODO: map merchant → tenant/connection, enqueue sync job `webhook-event`.
  console.info("[loyverse:webhook] accepted", {
    type: (payload as { type?: string })?.type,
  });

  return NextResponse.json({ ok: true });
}
