import Link from "next/link";
import { Button } from "@/components/ui/button";

export default async function IntegracionesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const error = typeof params.error === "string" ? params.error : null;
  const connected =
    typeof params.connected === "string" ? params.connected : null;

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
          API oficial v1.0 · OAuth · READ + WRITE en recursos mutables
          documentados. Endpoints inventados: no.
        </p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Button asChild>
            <a href="/api/integrations/loyverse/oauth/start">
              Conectar Loyverse
            </a>
          </Button>
          <Button asChild variant="outline">
            <Link href="/inicio">Volver al inicio</Link>
          </Button>
        </div>
        <ul className="mt-6 list-disc space-y-1 pl-5 text-sm text-[var(--muted-foreground)]">
          <li>Authorize: api.loyverse.com/oauth/authorize</li>
          <li>Token: api.loyverse.com/oauth/token</li>
          <li>Webhook stub: POST /api/webhooks/loyverse</li>
          <li>Sync: cola BullMQ loyverse-sync (worker)</li>
        </ul>
      </section>
    </div>
  );
}
