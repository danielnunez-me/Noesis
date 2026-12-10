import {
  getLoyverseAccessTokenForLocal,
  isLoyversePatConfigured,
} from "@/lib/env";
import { loyverseConnector } from "@/modules/integrations/loyverse";
import { IntegrationsPanel } from "@/components/integrations/integrations-panel";

export default async function IntegracionesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const errorRaw = typeof params.error === "string" ? params.error : null;
  const error =
    errorRaw === "oauth_no_configurado"
      ? "OAuth no configurado. Define LOYVERSE_CLIENT_ID y LOYVERSE_CLIENT_SECRET en Coolify / .env. El PAT local sigue disponible para pruebas."
      : errorRaw;
  const connected =
    typeof params.connected === "string" ? params.connected : null;

  const patReady = isLoyversePatConfigured();

  let patStatus: {
    ok: boolean;
    businessName?: string | null;
    message?: string;
  } | null = null;

  if (patReady) {
    try {
      const token = getLoyverseAccessTokenForLocal();
      if (token) {
        const merchant = await loyverseConnector.pullMerchant(token);
        const businessName =
          merchant &&
          typeof merchant === "object" &&
          "business_name" in merchant &&
          typeof (merchant as { business_name?: unknown }).business_name ===
            "string"
            ? (merchant as { business_name: string }).business_name
            : null;
        patStatus = {
          ok: true,
          businessName,
          message: "PAT local (Bearer) respondió en GET /merchant/.",
        };
      }
    } catch (err) {
      patStatus = {
        ok: false,
        message:
          err instanceof Error
            ? err.message
            : "No se pudo validar el PAT contra Loyverse.",
      };
    }
  }

  return (
    <IntegrationsPanel
      oauthError={error}
      connected={connected}
      patStatus={patStatus}
    />
  );
}
