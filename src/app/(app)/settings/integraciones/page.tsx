import Link from "next/link";
import { Button } from "@/components/ui/button";
import { SyncButton } from "@/components/integrations/sync-button";
import {
  getLoyverseAccessTokenForLocal,
  isLoyverseConfigured,
  isLoyversePatConfigured,
} from "@/lib/env";
import { loyverseConnector } from "@/modules/integrations/loyverse";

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

  const oauthReady = isLoyverseConfigured();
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
    <div className="mx-auto max-w-2xl px-6 py-10">
      <p className="text-sm text-[var(--muted-foreground)]">
        <Link href="/settings" className="hover:underline">
          Ajustes
        </Link>{" "}
        / Integraciones
      </p>
      <h1 className="mt-2 font-[family-name:var(--font-display)] text-2xl">
        Integraciones
      </h1>
      <p className="mt-2 text-sm text-[var(--muted-foreground)]">
        Conecta tu punto de venta. Los tokens se cifran en reposo y nunca se
        exponen al frontend.
      </p>

      {error ? (
        <p className="mt-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
          Error OAuth: {error}
        </p>
      ) : null}
      {connected ? (
        <p className="mt-4 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          Callback OK ({connected}). Persistencia de conexión llega en el
          siguiente slice.
        </p>
      ) : null}

      <section className="mt-8 border-t border-[var(--border)] pt-6">
        <h2 className="text-lg font-medium">Loyverse</h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          API oficial v1.0 · OAuth (producción) · PAT local opcional para
          pruebas. Endpoints inventados: no.
        </p>

        <dl className="mt-4 space-y-2 text-sm">
          <div className="flex flex-wrap gap-2">
            <dt className="text-[var(--muted-foreground)]">OAuth app:</dt>
            <dd>{oauthReady ? "credenciales presentes" : "no configurado"}</dd>
          </div>
          <div className="flex flex-wrap gap-2">
            <dt className="text-[var(--muted-foreground)]">PAT local:</dt>
            <dd>
              {patReady
                ? patStatus?.ok
                  ? `activo${patStatus.businessName ? ` · ${patStatus.businessName}` : ""}`
                  : "presente pero falló la prueba"
                : "no configurado"}
            </dd>
          </div>
          {patStatus && !patStatus.ok ? (
            <p className="text-sm text-red-800">{patStatus.message}</p>
          ) : null}
          {patStatus?.ok ? (
            <p className="text-sm text-emerald-900">{patStatus.message}</p>
          ) : null}
        </dl>

        <div className="mt-4 flex flex-wrap gap-3">
          <Button asChild>
            <a href="/api/integrations/loyverse/oauth/start">
              Conectar Loyverse (OAuth)
            </a>
          </Button>
          <Button asChild variant="outline">
            <a href="/api/integrations/loyverse/status">Probar estado API</a>
          </Button>
          {patReady ? <SyncButton /> : null}
          <Button asChild variant="ghost">
            <Link href="/inicio">Volver al inicio</Link>
          </Button>
        </div>
        <ul className="mt-6 list-disc space-y-1 pl-5 text-sm text-[var(--muted-foreground)]">
          <li>Authorize: api.loyverse.com/oauth/authorize</li>
          <li>Token: api.loyverse.com/oauth/token</li>
          <li>PAT local: Bearer en GET /merchant/ (LOYVERSE_ACCESS_TOKEN)</li>
          <li>
            Sync escribe mirrors en Postgres; el chat lee solo DB (no Loyverse en
            caliente)
          </li>
          <li>Webhook: POST /api/webhooks/loyverse → cola incremental</li>
          <li>Cola BullMQ: loyverse-sync (worker)</li>
        </ul>
      </section>
    </div>
  );
}
