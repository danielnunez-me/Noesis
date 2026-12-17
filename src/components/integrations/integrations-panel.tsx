"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { SyncButton } from "@/components/integrations/sync-button";
import {
  SETTINGS_CONTENT_TOP,
  SETTINGS_PAGE_HEADER,
  SETTINGS_SUBTITLE,
} from "@/components/settings/settings-chrome";
import { SettingsTabStrip } from "@/components/settings/settings-tab-strip";
import { cn } from "@/lib/utils";

type CategoryId = "pos" | "ai" | "messaging" | "other";

type CatalogItem = { id: string; name: string; available: boolean };

type IntegrationsPayload = {
  categories: { id: CategoryId; label: string }[];
  integrations: {
    loyverse: {
      oauthConfigured: boolean;
      patConfigured: boolean;
      backofficeConfigured: boolean;
      redirectUri: string;
      scopes: string;
      scopeList: string[];
      clientIdMasked: string | null;
      hasClientSecret: boolean;
      hasPatToken: boolean;
      hasBackofficeEmail: boolean;
      hasBackofficePassword: boolean;
      authorizeUrl: string;
      tokenUrl: string;
      webhookPath: string;
    };
    gemini: {
      configured: boolean;
      model: string;
      envModel: string;
      hasApiKey: boolean;
      hasTenantOverride: boolean;
    };
    messaging: {
      notes: string;
      connected: boolean;
    };
  };
  catalog: Record<CategoryId, CatalogItem[]>;
  canEdit: boolean;
  error?: string;
};

type RailItem = {
  id: string;
  name: string;
  status: string;
  statusTone: "ok" | "warn" | "muted";
  subtitle?: string;
  kind: "live" | "placeholder";
};

const CATEGORY_ORDER: CategoryId[] = ["pos", "ai", "messaging", "other"];

const RAIL_TITLES: Record<CategoryId, string> = {
  pos: "Proveedores POS",
  ai: "Proveedores de IA",
  messaging: "Canales",
  other: "Otros sistemas",
};

function StatusDot({ tone }: { tone: RailItem["statusTone"] }) {
  return (
    <span
      className={cn(
        "mt-1 size-1.5 shrink-0 rounded-full",
        tone === "ok" && "bg-emerald-600",
        tone === "warn" && "bg-amber-500",
        tone === "muted" && "bg-[var(--muted-foreground)]/50",
      )}
    />
  );
}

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
  const [selectedId, setSelectedId] = useState("loyverse");
  const [connectOpen, setConnectOpen] = useState(false);
  const [data, setData] = useState<IntegrationsPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [geminiModel, setGeminiModel] = useState("");
  const [messagingNotes, setMessagingNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [statusProbe, setStatusProbe] = useState<string | null>(null);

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

  const railItems = useMemo((): RailItem[] => {
    if (!data) return [];
    const loy = data.integrations.loyverse;
    const gem = data.integrations.gemini;

    if (tab === "pos") {
      const loyStatus = !loy.patConfigured && !loy.oauthConfigured
        ? { status: "Sin credenciales", tone: "muted" as const }
        : patStatus && !patStatus.ok
          ? { status: "Error PAT", tone: "warn" as const }
          : loy.patConfigured && patStatus?.ok
            ? { status: "Activo (PAT)", tone: "ok" as const }
            : loy.oauthConfigured
              ? { status: "OAuth listo", tone: "ok" as const }
              : { status: "PAT presente", tone: "warn" as const };

      return [
        {
          id: "loyverse",
          name: "Loyverse",
          status: loyStatus.status,
          statusTone: loyStatus.tone,
          subtitle: patStatus?.businessName ?? undefined,
          kind: "live",
        },
        {
          id: "square",
          name: "Square",
          status: "Próximamente",
          statusTone: "muted",
          kind: "placeholder",
        },
        {
          id: "shopify_pos",
          name: "Shopify POS",
          status: "Próximamente",
          statusTone: "muted",
          kind: "placeholder",
        },
      ];
    }

    if (tab === "ai") {
      return [
        {
          id: "gemini",
          name: "Google Gemini",
          status: gem.configured ? "API key lista" : "Sin API key",
          statusTone: gem.configured ? "ok" : "warn",
          subtitle: gem.model,
          kind: "live",
        },
        {
          id: "openai",
          name: "OpenAI",
          status: "Próximamente",
          statusTone: "muted",
          kind: "placeholder",
        },
      ];
    }

    if (tab === "messaging") {
      return [
        {
          id: "messaging_notes",
          name: "Notas de canales",
          status: data.integrations.messaging.connected
            ? "Conectado"
            : "Sin canal",
          statusTone: "muted",
          kind: "live",
        },
        {
          id: "whatsapp",
          name: "WhatsApp",
          status: "Próximamente",
          statusTone: "muted",
          kind: "placeholder",
        },
        {
          id: "telegram",
          name: "Telegram",
          status: "Próximamente",
          statusTone: "muted",
          kind: "placeholder",
        },
      ];
    }

    return [
      {
        id: "webhooks_custom",
        name: "Webhook personalizado",
        status: "Próximamente",
        statusTone: "muted",
        kind: "placeholder",
      },
    ];
  }, [data, tab, patStatus]);

  useEffect(() => {
    const first = railItems[0];
    if (!first) return;
    if (!railItems.some((r) => r.id === selectedId)) {
      setSelectedId(first.id);
      setConnectOpen(false);
    }
  }, [railItems, selectedId]);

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

  async function probeStatus() {
    setStatusProbe(null);
    try {
      const res = await fetch("/api/integrations/loyverse/status");
      const text = await res.text();
      setStatusProbe(
        res.ok
          ? `Estado OK (${res.status}). ${text.slice(0, 180)}`
          : `Error ${res.status}: ${text.slice(0, 180)}`,
      );
    } catch {
      setStatusProbe("No se pudo contactar el endpoint de estado.");
    }
  }

  const loy = data?.integrations.loyverse;
  const gem = data?.integrations.gemini;
  const selected = railItems.find((r) => r.id === selectedId) ?? null;
  const catalog = data?.catalog?.[tab] ?? [];
  const showConnectCta = tab === "pos" || tab === "ai" || tab === "messaging";

  return (
    <div className="relative w-full">
      <header className={SETTINGS_PAGE_HEADER}>
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Integraciones
        </h1>
        <p className={SETTINGS_SUBTITLE}>
          Conecta tu punto de venta, la IA y los canales de mensajería. Puedes
          revisar el estado y ajustar opciones sin perder lo que ya está
          vinculado.
        </p>
        <SettingsTabStrip
          aria-label="Categorías de integración"
          items={categories.map((c) => ({ id: c.id, label: c.label }))}
          value={connectOpen ? "" : tab}
          onChange={(id) => {
            setTab(id as CategoryId);
            setConnectOpen(false);
            setSavedMsg(null);
            setStatusProbe(null);
          }}
        />
      </header>

      {oauthError ? (
        <p className="mt-4 rounded-md border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/40 dark:text-red-100">
          Error OAuth: {oauthError}
        </p>
      ) : null}
      {connected ? (
        <p className="mt-4 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          Callback OK ({connected}). La conexión Loyverse se preservó.
        </p>
      ) : null}
      {savedMsg ? (
        <p className="mt-4 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          {savedMsg}
        </p>
      ) : null}
      {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}

      {loading ? (
        <p
          className={`${SETTINGS_CONTENT_TOP} text-sm text-[var(--muted-foreground)]`}
        >
          Cargando…
        </p>
      ) : (
        <div
          className={`${SETTINGS_CONTENT_TOP} grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]`}
        >
          <aside className="rounded-lg border border-[var(--border)]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2.5">
              <h2 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                {RAIL_TITLES[tab]}
              </h2>
              {showConnectCta ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setConnectOpen(true)}
                >
                  <Plus className="size-3.5" aria-hidden />
                  Conectar nuevo…
                </Button>
              ) : null}
            </div>
            <ul className="max-h-[28rem] overflow-y-auto p-1.5">
              {railItems.map((item) => (
                <li key={item.id}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedId(item.id);
                      setConnectOpen(false);
                      setStatusProbe(null);
                    }}
                    className={cn(
                      "flex w-full items-start gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors",
                      !connectOpen && selectedId === item.id
                        ? "bg-[var(--sidebar-active)]"
                        : "hover:bg-[var(--muted)]/60",
                    )}
                  >
                    <StatusDot tone={item.statusTone} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">
                        {item.name}
                      </span>
                      <span className="block text-xs text-[var(--muted-foreground)]">
                        {item.status}
                        {item.subtitle ? ` · ${item.subtitle}` : ""}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className="flex min-h-[28rem] flex-col rounded-lg border border-[var(--border)]">
            {connectOpen ? (
              <>
                <div className="border-b border-[var(--border)] px-4 py-3">
                  <h3 className="font-[family-name:var(--font-display)] text-lg">
                    Conectar nuevo
                  </h3>
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                    Catálogo de {categories.find((c) => c.id === tab)?.label}.
                    Los sistemas marcados como próximamente no alteran
                    conexiones existentes.
                  </p>
                </div>
                <ul className="flex-1 space-y-2 overflow-y-auto p-4">
                  {catalog.map((item) => (
                    <li
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[var(--border)] px-3 py-3"
                    >
                      <div>
                        <p className="text-sm font-medium">{item.name}</p>
                        <p className="text-xs text-[var(--muted-foreground)]">
                          {item.available
                            ? "Disponible en esta categoría"
                            : "Placeholder — sin cambios en Loyverse/Gemini"}
                        </p>
                      </div>
                      {item.available ? (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => {
                            setSelectedId(item.id);
                            setConnectOpen(false);
                          }}
                        >
                          Abrir
                        </Button>
                      ) : (
                        <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]">
                          Pronto
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              </>
            ) : selected?.kind === "placeholder" ? (
              <>
                <div className="border-b border-[var(--border)] px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-[family-name:var(--font-display)] text-lg">
                        {selected.name}
                      </h3>
                      <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                        Integración futura. No afecta OAuth, PAT ni sync de
                        Loyverse/Gemini.
                      </p>
                    </div>
                    <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]">
                      placeholder
                    </span>
                  </div>
                </div>
                <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--muted-foreground)]">
                  Aún no hay credenciales ni webhooks para este sistema.
                </div>
              </>
            ) : selectedId === "loyverse" && loy ? (
              <>
                <div className="border-b border-[var(--border)] px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h3 className="font-[family-name:var(--font-display)] text-lg">
                        Loyverse
                      </h3>
                      <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                        API oficial v1.0 · OAuth (producción) · PAT local
                        opcional.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded-full border border-[var(--primary)]/40 bg-[var(--primary)] px-2.5 py-1 text-xs font-semibold tracking-wide text-[var(--primary-foreground)]">
                        POS
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide",
                          patStatus?.ok || loy.oauthConfigured
                            ? "border border-emerald-700/30 bg-emerald-600 text-white dark:border-emerald-400/40 dark:bg-emerald-500 dark:text-emerald-950"
                            : "border border-[var(--border)] bg-[var(--muted)] text-[var(--muted-foreground)]",
                        )}
                      >
                        {patStatus?.ok
                          ? "conectado"
                          : loy.oauthConfigured
                            ? "oauth listo"
                            : "pendiente"}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                  <div className="rounded-md border border-[var(--border)]">
                    <div className="border-b border-[var(--border)] px-3 py-2">
                      <h4 className="text-sm font-medium">Credenciales</h4>
                      <p className="text-xs text-[var(--muted-foreground)]">
                        Secretos solo en servidor / Coolify. Aquí ves máscaras
                        y estado.
                      </p>
                    </div>
                    <dl className="grid gap-3 px-3 py-3 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-xs text-[var(--muted-foreground)]">
                          Client ID
                        </dt>
                        <dd className="mt-1 font-mono text-xs">
                          {loy.clientIdMasked ?? "— no configurado —"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[var(--muted-foreground)]">
                          Client secret
                        </dt>
                        <dd className="mt-1 font-mono text-xs">
                          {loy.hasClientSecret
                            ? "•••••••• (presente)"
                            : "— no configurado —"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[var(--muted-foreground)]">
                          PAT / token local
                        </dt>
                        <dd className="mt-1 font-mono text-xs">
                          {loy.hasPatToken
                            ? "•••••••• (presente)"
                            : "— no configurado —"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[var(--muted-foreground)]">
                          Back Office email
                        </dt>
                        <dd className="mt-1 font-mono text-xs">
                          {loy.hasBackofficeEmail
                            ? "•••••••• (presente)"
                            : "— no configurado —"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[var(--muted-foreground)]">
                          Back Office password
                        </dt>
                        <dd className="mt-1 font-mono text-xs">
                          {loy.hasBackofficePassword
                            ? "•••••••• (presente)"
                            : "— no configurado —"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[var(--muted-foreground)]">
                          Redirect URI
                        </dt>
                        <dd className="mt-1 break-all font-mono text-[11px]">
                          {loy.redirectUri}
                        </dd>
                      </div>
                    </dl>
                    {!loy.backofficeConfigured ? (
                      <p className="border-t border-amber-700/25 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 dark:border-amber-400/30 dark:bg-amber-500/15 dark:text-amber-100">
                        Sync Back Office pendiente: configura{" "}
                        <span className="font-mono text-xs">
                          LOYVERSE_EMAIL
                        </span>{" "}
                        y{" "}
                        <span className="font-mono text-xs">
                          LOYVERSE_PASSWORD
                        </span>{" "}
                        en secretos del entorno (nunca en el chat).
                      </p>
                    ) : null}
                    {patStatus?.ok ? (
                      <p className="border-t border-emerald-700/25 bg-emerald-100 px-3 py-2.5 text-sm font-medium text-emerald-950 dark:border-emerald-400/30 dark:bg-emerald-500/20 dark:text-emerald-100">
                        {patStatus.message}
                        {patStatus.businessName
                          ? ` · ${patStatus.businessName}`
                          : ""}
                      </p>
                    ) : null}
                    {patStatus && !patStatus.ok ? (
                      <p className="border-t border-red-700/25 bg-red-100 px-3 py-2.5 text-sm font-medium text-red-950 dark:border-red-400/30 dark:bg-red-500/20 dark:text-red-100">
                        {patStatus.message}
                      </p>
                    ) : null}
                  </div>

                  <div className="rounded-md border border-[var(--border)]">
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
                      <div>
                        <h4 className="text-sm font-medium">
                          Alcances (scopes)
                        </h4>
                        <p className="text-xs text-[var(--muted-foreground)]">
                          Definidos en env. Solo lectura — no desconecta tokens.
                        </p>
                      </div>
                      <span className="text-xs text-[var(--muted-foreground)]">
                        {loy.scopeList.length} activos
                      </span>
                    </div>
                    <ul className="grid gap-1 p-2 sm:grid-cols-2">
                      {loy.scopeList.map((scope) => (
                        <li key={scope}>
                          <label className="flex cursor-default items-center gap-2 rounded-md px-2 py-1.5 text-sm">
                            <input type="checkbox" checked readOnly disabled />
                            <span className="font-mono text-xs">{scope}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="rounded-md border border-[var(--border)]">
                    <div className="border-b border-[var(--border)] px-3 py-2">
                      <h4 className="text-sm font-medium">
                        Webhooks y sincronización
                      </h4>
                    </div>
                    <div className="space-y-3 px-3 py-3 text-sm">
                      <div>
                        <p className="text-xs text-[var(--muted-foreground)]">
                          Webhook
                        </p>
                        <p className="mt-1 font-mono text-xs">
                          POST {loy.webhookPath}
                        </p>
                        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                          Encola sync incremental (BullMQ). No expone tokens.
                        </p>
                      </div>
                      <div className="grid gap-1 text-xs text-[var(--muted-foreground)]">
                        <p>
                          Authorize:{" "}
                          <span className="font-mono">{loy.authorizeUrl}</span>
                        </p>
                        <p>
                          Token:{" "}
                          <span className="font-mono">{loy.tokenUrl}</span>
                        </p>
                      </div>
                      <div className="flex flex-col gap-2 pt-1">
                        <div className="flex flex-wrap gap-2">
                          <Button asChild>
                            <a href="/api/integrations/loyverse/oauth/start">
                              Conectar Loyverse (OAuth)
                            </a>
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => void probeStatus()}
                          >
                            Probar estado API
                          </Button>
                          {loy.patConfigured ? (
                            <>
                              <SyncButton
                                kind="incremental"
                                label="Sincronizar mirrors (incremental)"
                              />
                              <SyncButton
                                kind="historical"
                                label="Actualizar turnos + recibos (solo nuevos)"
                                resources="shifts,receipts"
                              />
                              <SyncButton
                                kind="historical"
                                forceFull
                                label="Re-sync completo turnos + recibos"
                                resources="shifts,receipts"
                              />
                            </>
                          ) : null}
                          <SyncButton
                            kind="backoffice"
                            label={
                              loy.backofficeConfigured
                                ? "Sync Back Office (solo nuevos/cambios)"
                                : "Probar Sync Back Office (faltan credenciales)"
                            }
                            resources="purchase_orders,stock_adjustments,inventory_counts,timecards,timeclock"
                          />
                          {loy.backofficeConfigured ? (
                            <SyncButton
                              kind="backoffice"
                              forceFull
                              label="Re-sync completo Back Office"
                              resources="purchase_orders,stock_adjustments,inventory_counts,timecards,timeclock"
                            />
                          ) : null}
                        </div>
                        <p className="text-xs text-[var(--muted-foreground)]">
                          Back Office usa login r.loyverse.com (no es la API
                          pública). Por defecto reanuda desde watermarks y
                          omite filas sin cambios; usa re-sync completo solo
                          cuando haga falta.
                        </p>
                        {statusProbe ? (
                          <p className="text-xs text-[var(--muted-foreground)]">
                            {statusProbe}
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              </>
            ) : selectedId === "gemini" && gem ? (
              <>
                <div className="border-b border-[var(--border)] px-4 py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h3 className="font-[family-name:var(--font-display)] text-lg">
                        Google Gemini
                      </h3>
                      <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                        AI SDK · la API key permanece en el servidor.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      <span className="rounded-full border border-[var(--primary)]/40 bg-[var(--primary)] px-2.5 py-1 text-xs font-semibold tracking-wide text-[var(--primary-foreground)]">
                        IA
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2.5 py-1 text-xs font-semibold tracking-wide",
                          gem.configured
                            ? "border border-emerald-700/30 bg-emerald-600 text-white dark:border-emerald-400/40 dark:bg-emerald-500 dark:text-emerald-950"
                            : "border border-[var(--border)] bg-[var(--muted)] text-[var(--muted-foreground)]",
                        )}
                      >
                        {gem.configured ? "configurado" : "sin key"}
                      </span>
                    </div>
                  </div>
                </div>
                <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                  <div className="rounded-md border border-[var(--border)]">
                    <div className="border-b border-[var(--border)] px-3 py-2">
                      <h4 className="text-sm font-medium">Credenciales</h4>
                    </div>
                    <dl className="grid gap-3 px-3 py-3 text-sm sm:grid-cols-2">
                      <div>
                        <dt className="text-xs text-[var(--muted-foreground)]">
                          API key
                        </dt>
                        <dd className="mt-1 font-mono text-xs">
                          {gem.hasApiKey
                            ? "•••••••• (presente)"
                            : "GOOGLE_GENERATIVE_AI_API_KEY no definida"}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-xs text-[var(--muted-foreground)]">
                          Modelo env
                        </dt>
                        <dd className="mt-1 font-mono text-xs">
                          {gem.envModel}
                        </dd>
                      </div>
                    </dl>
                  </div>
                  <form
                    onSubmit={saveAi}
                    className="space-y-3 rounded-md border border-[var(--border)] p-3"
                  >
                    <h4 className="text-sm font-medium">Modelo del tenant</h4>
                    <label className="block text-sm">
                      Modelo preferido
                      <input
                        value={geminiModel}
                        onChange={(e) => setGeminiModel(e.target.value)}
                        disabled={!data?.canEdit}
                        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 font-mono text-sm"
                        placeholder={gem.envModel}
                      />
                    </label>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Guardar el modelo no reinicia Loyverse ni otros
                      conectores.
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
                        Sin permiso para editar.
                      </p>
                    )}
                  </form>
                </div>
              </>
            ) : selectedId === "messaging_notes" ? (
              <>
                <div className="border-b border-[var(--border)] px-4 py-3">
                  <h3 className="font-[family-name:var(--font-display)] text-lg">
                    Mensajería
                  </h3>
                  <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                    Notas internas por tenant. WhatsApp / Telegram llegarán
                    después.
                  </p>
                </div>
                <form
                  onSubmit={saveMessaging}
                  className="flex min-h-0 flex-1 flex-col"
                >
                  <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
                    <label className="block text-sm">
                      Notas
                      <textarea
                        rows={6}
                        value={messagingNotes}
                        onChange={(e) => setMessagingNotes(e.target.value)}
                        disabled={!data?.canEdit}
                        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
                      />
                    </label>
                  </div>
                  <div className="sticky bottom-0 flex flex-wrap gap-2 border-t border-[var(--border)] bg-[var(--background)]/95 px-4 py-3 backdrop-blur">
                    {data?.canEdit ? (
                      <Button type="submit" disabled={saving}>
                        {saving ? "Guardando…" : "Guardar notas"}
                      </Button>
                    ) : (
                      <p className="text-sm text-[var(--muted-foreground)]">
                        Sin permiso para editar.
                      </p>
                    )}
                  </div>
                </form>
              </>
            ) : (
              <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--muted-foreground)]">
                Selecciona un proveedor en el rail.
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
