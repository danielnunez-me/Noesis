"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { SyncButton } from "@/components/integrations/sync-button";
import { cn } from "@/lib/utils";

type CategoryId = "pos" | "ai" | "messaging" | "other";

type IntegrationsPayload = {
  categories: { id: CategoryId; label: string }[];
  integrations: {
    loyverse: {
      oauthConfigured: boolean;
      patConfigured: boolean;
      redirectUri: string;
      scopes: string;
    };
    gemini: {
      configured: boolean;
      model: string;
      envModel: string;
      hasTenantOverride: boolean;
    };
    messaging: {
      notes: string;
      connected: boolean;
    };
  };
  canEdit: boolean;
  error?: string;
};

const CATEGORY_ORDER: CategoryId[] = ["pos", "ai", "messaging", "other"];

export function IntegrationsPanel({
  oauthError,
  connected,
  patStatus,
}: {
  oauthError: string | null;
  connected: string | null;
  patStatus: {
    ok: boolean;
    businessName?: string | null;
    message?: string;
  } | null;
}) {
  const [tab, setTab] = useState<CategoryId>("pos");
  const [data, setData] = useState<IntegrationsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [geminiModel, setGeminiModel] = useState("");
  const [messagingNotes, setMessagingNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetch("/api/settings/integrations");
    const json = (await res.json()) as IntegrationsPayload;
    if (!res.ok) {
      setError(json.error ?? "No se pudo cargar");
      setLoading(false);
      return;
    }
    setData(json);
    setGeminiModel(json.integrations.gemini.model);
    setMessagingNotes(json.integrations.messaging.notes);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const categories = useMemo(() => {
    const fromApi = data?.categories ?? [];
    const byId = new Map(fromApi.map((c) => [c.id, c]));
    return CATEGORY_ORDER.map(
      (id) => byId.get(id) ?? { id, label: id.toUpperCase() },
    );
  }, [data]);

  async function saveAi(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setError(null);
    const res = await fetch("/api/settings/integrations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ geminiModel }),
    });
    const json = (await res.json()) as { error?: string };
    setSaving(false);
    if (!res.ok) {
      setError(json.error ?? "No se pudo guardar");
      return;
    }
    setSavedMsg("Modelo Gemini guardado. La conexión POS no se modificó.");
    await load();
  }

  async function saveMessaging(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setSavedMsg(null);
    setError(null);
    const res = await fetch("/api/settings/integrations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messagingNotes }),
    });
    const json = (await res.json()) as { error?: string };
    setSaving(false);
    if (!res.ok) {
      setError(json.error ?? "No se pudo guardar");
      return;
    }
    setSavedMsg("Notas de mensajería guardadas.");
    await load();
  }

  const loy = data?.integrations.loyverse;
  const gem = data?.integrations.gemini;

  return (
    <div className="mx-auto max-w-2xl px-6 py-10">
      <header className="sticky top-0 z-10 -mx-6 border-b border-[var(--border)] bg-[var(--background)]/95 px-6 py-4 backdrop-blur">
        <p className="text-sm text-[var(--muted-foreground)]">
          <Link href="/settings" className="hover:underline">
            Ajustes
          </Link>{" "}
          / Integraciones
        </p>
        <h1 className="mt-2 font-[family-name:var(--font-display)] text-2xl">
          Integraciones
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Organizadas por categoría. Editar configuración no reinicia el estado
          de conexión.
        </p>

        <nav
          className="mt-4 flex gap-1 overflow-x-auto pb-1"
          aria-label="Categorías de integración"
        >
          {categories.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setTab(c.id);
                setSavedMsg(null);
              }}
              className={cn(
                "shrink-0 rounded-md px-3 py-1.5 text-sm transition-colors",
                tab === c.id
                  ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
                  : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]",
              )}
            >
              {c.label}
            </button>
          ))}
        </nav>
      </header>

      {oauthError ? (
        <p className="mt-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800">
          Error OAuth: {oauthError}
        </p>
      ) : null}
      {connected ? (
        <p className="mt-4 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          Callback OK ({connected}). Persistencia de conexión llega en el
          siguiente slice.
        </p>
      ) : null}
      {savedMsg ? (
        <p className="mt-4 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {savedMsg}
        </p>
      ) : null}
      {error ? (
        <p className="mt-4 text-sm text-red-700">{error}</p>
      ) : null}
      {loading ? (
        <p className="mt-8 text-sm text-[var(--muted-foreground)]">Cargando…</p>
      ) : null}

      {!loading && tab === "pos" && loy ? (
        <section className="mt-8 border-t border-[var(--border)] pt-6">
          <h2 className="text-lg font-medium">Loyverse</h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Categoría POS · API oficial v1.0 · OAuth (producción) · PAT local
            opcional.
          </p>

          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex flex-wrap gap-2">
              <dt className="text-[var(--muted-foreground)]">OAuth app:</dt>
              <dd>
                {loy.oauthConfigured
                  ? "credenciales presentes"
                  : "no configurado"}
              </dd>
            </div>
            <div className="flex flex-wrap gap-2">
              <dt className="text-[var(--muted-foreground)]">PAT local:</dt>
              <dd>
                {loy.patConfigured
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

          <div className="mt-6 space-y-3 rounded-md border border-[var(--border)] p-4 text-sm">
            <p className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Configuración (no desconecta)
            </p>
            <label className="block">
              Redirect URI
              <input
                readOnly
                value={loy.redirectUri}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--muted)]/30 px-3 py-2 font-mono text-xs"
              />
            </label>
            <label className="block">
              Scopes
              <textarea
                readOnly
                rows={4}
                value={loy.scopes}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--muted)]/30 px-3 py-2 font-mono text-xs"
              />
            </label>
            <p className="text-xs text-[var(--muted-foreground)]">
              Client ID/Secret viven en Coolify / .env. Cambiar scopes en env no
              borra tokens ya guardados.
            </p>
          </div>

          <div className="mt-4 flex flex-wrap gap-3">
            <Button asChild>
              <a href="/api/integrations/loyverse/oauth/start">
                Conectar Loyverse (OAuth)
              </a>
            </Button>
            <Button asChild variant="outline">
              <a href="/api/integrations/loyverse/status">Probar estado API</a>
            </Button>
            {loy.patConfigured ? <SyncButton /> : null}
          </div>
          <ul className="mt-6 list-disc space-y-1 pl-5 text-sm text-[var(--muted-foreground)]">
            <li>Authorize: api.loyverse.com/oauth/authorize</li>
            <li>Token: api.loyverse.com/oauth/token</li>
            <li>Sync escribe mirrors en Postgres; el chat lee solo DB</li>
            <li>Webhook: POST /api/webhooks/loyverse → cola incremental</li>
          </ul>
        </section>
      ) : null}

      {!loading && tab === "ai" && gem ? (
        <section className="mt-8 border-t border-[var(--border)] pt-6">
          <h2 className="text-lg font-medium">Google Gemini</h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Categoría IA · AI SDK. La API key permanece en el servidor.
          </p>
          <dl className="mt-4 space-y-2 text-sm">
            <div className="flex flex-wrap gap-2">
              <dt className="text-[var(--muted-foreground)]">Estado:</dt>
              <dd>
                {gem.configured
                  ? "API key configurada"
                  : "GOOGLE_GENERATIVE_AI_API_KEY no definida"}
              </dd>
            </div>
            <div className="flex flex-wrap gap-2">
              <dt className="text-[var(--muted-foreground)]">Env default:</dt>
              <dd className="font-mono text-xs">{gem.envModel}</dd>
            </div>
          </dl>

          <form onSubmit={saveAi} className="mt-6 space-y-3">
            <label className="block text-sm">
              Modelo preferido (tenant)
              <input
                value={geminiModel}
                onChange={(e) => setGeminiModel(e.target.value)}
                disabled={!data?.canEdit}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 font-mono text-sm"
                placeholder={gem.envModel}
              />
            </label>
            <p className="text-xs text-[var(--muted-foreground)]">
              Guardar el modelo no reinicia Loyverse ni otros conectores.
              {gem.hasTenantOverride
                ? " Hay un override de tenant activo."
                : " Usando valor de entorno hasta que guardes uno."}
            </p>
            {data?.canEdit ? (
              <Button type="submit" disabled={saving}>
                {saving ? "Guardando…" : "Guardar modelo"}
              </Button>
            ) : (
              <p className="text-sm text-[var(--muted-foreground)]">
                Sin permiso para editar (settings.manage / admin).
              </p>
            )}
          </form>
        </section>
      ) : null}

      {!loading && tab === "messaging" ? (
        <section className="mt-8 border-t border-[var(--border)] pt-6">
          <h2 className="text-lg font-medium">Mensajería</h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Canales futuros (WhatsApp, Telegram). Notas internas por tenant.
          </p>
          <form onSubmit={saveMessaging} className="mt-6 space-y-3">
            <label className="block text-sm">
              Notas
              <textarea
                rows={4}
                value={messagingNotes}
                onChange={(e) => setMessagingNotes(e.target.value)}
                disabled={!data?.canEdit}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
              />
            </label>
            {data?.canEdit ? (
              <Button type="submit" disabled={saving}>
                {saving ? "Guardando…" : "Guardar notas"}
              </Button>
            ) : null}
          </form>
        </section>
      ) : null}

      {!loading && tab === "other" ? (
        <section className="mt-8 border-t border-[var(--border)] pt-6">
          <h2 className="text-lg font-medium">Otros</h2>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Aún no hay integraciones en esta categoría. Loyverse está en POS;
            Gemini en IA.
          </p>
          <Button asChild variant="ghost" className="mt-4">
            <Link href="/inicio">Volver al inicio</Link>
          </Button>
        </section>
      ) : null}
    </div>
  );
}
