"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Download,
  History,
  Home,
  Lightbulb,
  Plus,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { MarkdownMessage } from "@/components/chat/markdown-message";
import { getModuleByAgent } from "@/lib/modules/catalog";
import { promptsForAgent } from "@/lib/modules/prompts";
import { cn } from "@/lib/utils";

type Msg = { id?: string; role: "user" | "assistant"; content: string };
type ConvSummary = {
  id: string;
  title: string | null;
  moduleAgent: string;
  updatedAt: string;
};

const HISTORY_KEY = "noesis.chat.historyCollapsed";

export function ModuleChat({ agent }: { agent: string }) {
  const agentKey = agent.trim() || "general";
  const isGeneral = agentKey === "general";
  const mod = getModuleByAgent(agentKey);
  const agentLabel = isGeneral ? "Chat" : (mod?.name ?? agentKey);
  const greeting = isGeneral
    ? "Hola. Soy NOESIS. Pregunta por ventas, inventario, clientes o el estado de sync."
    : agentKey === "contabilidad"
      ? "Hola. Soy el asistente de **Contabilidad**. Te explico cómo usar las herramientas del módulo y resuelvo dudas rápidas de tu negocio. Para un reporte completo usa [Generar Contabilidad](/modulos/contabilidad/generar)."
      : mod
      ? `Hola. Soy el agente de **${mod.name}** en NOESIS. ${mod.short}. Puedo consultar mirrors de Postgres (Loyverse sync) y datos manuales.`
      : "Hola. Soy NOESIS. Pregunta por ventas, inventario, clientes o el estado de sync.";

  const [presets, setPresets] = useState<string[]>(() =>
    promptsForAgent(agentKey, isGeneral ? null : mod),
  );
  const [conversations, setConversations] = useState<ConvSummary[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([
    { role: "assistant", content: greeting },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(true);
  /** Collapsed by default so the chat stays primary. */
  const [historyCollapsed, setHistoryCollapsed] = useState(true);
  const [presetsOpen, setPresetsOpen] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const presetsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let cancelled = false;
    const fallback = promptsForAgent(agentKey, isGeneral ? null : mod);
    setPresets(fallback);
    (async () => {
      try {
        const res = await fetch(
          `/api/settings/presets?agent=${encodeURIComponent(agentKey)}`,
        );
        if (!res.ok) return;
        const data = (await res.json()) as {
          presets?: { agent: string; prompts: string[] }[];
        };
        const row = data.presets?.find((p) => p.agent === agentKey);
        if (!cancelled && row?.prompts?.length) {
          setPresets(row.prompts);
        }
      } catch {
        /* keep defaults */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [agentKey, isGeneral, mod]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(HISTORY_KEY);
      if (raw === "0") setHistoryCollapsed(false);
      if (raw === "1") setHistoryCollapsed(true);
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    function onDocClick(e: MouseEvent) {
      if (!presetsRef.current?.contains(e.target as Node)) {
        setPresetsOpen(false);
      }
    }
    if (presetsOpen) {
      document.addEventListener("mousedown", onDocClick);
      return () => document.removeEventListener("mousedown", onDocClick);
    }
  }, [presetsOpen]);

  const toggleHistory = useCallback(() => {
    setHistoryCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(HISTORY_KEY, next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);

  const scrollToBottom = useCallback((smooth = true) => {
    requestAnimationFrame(() => {
      bottomRef.current?.scrollIntoView({
        behavior: smooth ? "smooth" : "auto",
        block: "end",
      });
    });
  }, []);

  useEffect(() => {
    scrollToBottom(true);
  }, [messages, loading, scrollToBottom]);

  const loadList = useCallback(async () => {
    const res = await fetch(
      `/api/conversations?agent=${encodeURIComponent(agentKey)}`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { conversations?: ConvSummary[] };
    const list = data.conversations ?? [];
    setConversations(list);
    return list;
  }, [agentKey]);

  const loadMessages = useCallback(
    async (id: string) => {
      const res = await fetch(`/api/conversations/${id}/messages`);
      if (!res.ok) return;
      const data = (await res.json()) as {
        messages?: { id: string; role: string; content: string | null }[];
      };
      const rows = (data.messages ?? [])
        .filter((m) => m.role === "user" || m.role === "assistant")
        .map((m) => ({
          id: m.id,
          role: m.role as "user" | "assistant",
          content: m.content ?? "",
        }));
      setMessages(
        rows.length ? rows : [{ role: "assistant", content: greeting }],
      );
      setConversationId(id);
      scrollToBottom(false);
    },
    [greeting, scrollToBottom],
  );

  const createConversation = useCallback(async () => {
    const res = await fetch("/api/conversations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ agent: agentKey }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { id?: string };
    if (!data.id) return null;
    await loadList();
    setConversationId(data.id);
    setMessages([{ role: "assistant", content: greeting }]);
    return data.id;
  }, [agentKey, greeting, loadList]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setBootstrapping(true);
      const list = await loadList();
      if (cancelled) return;
      if (list[0]) {
        await loadMessages(list[0].id);
      } else {
        await createConversation();
      }
      if (!cancelled) setBootstrapping(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [agentKey, loadList, loadMessages, createConversation]);

  async function persistMessages(
    convId: string,
    batch: { role: string; content: string }[],
  ) {
    const res = await fetch(`/api/conversations/${convId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: batch }),
    });
    if (res.ok) {
      const data = (await res.json()) as { title?: string };
      if (data.title) {
        setConversations((prev) =>
          prev.map((c) =>
            c.id === convId ? { ...c, title: data.title ?? c.title } : c,
          ),
        );
      }
    }
    await loadList();
  }

  async function onSend(e?: React.FormEvent, preset?: string) {
    e?.preventDefault();
    const text = (preset ?? input).trim();
    if (!text || loading) return;
    setPresetsOpen(false);

    let convId = conversationId;
    if (!convId) {
      convId = await createConversation();
      if (!convId) return;
    }

    const next: Msg[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setLoading(true);
    scrollToBottom(true);

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 45_000);

    try {
      await persistMessages(convId, [{ role: "user", content: text }]);

      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          messages: next,
          conversationId: convId,
          agent: agentKey,
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      let assistantText: string;
      if (contentType.includes("application/json")) {
        const data = (await res.json()) as { content?: string };
        assistantText =
          data.content ??
          "El chat aún no está conectado. Revisa las variables de entorno.";
      } else {
        assistantText = (await res.text()) || "Sin respuesta del modelo.";
      }

      setMessages([...next, { role: "assistant", content: assistantText }]);
      await persistMessages(convId, [
        { role: "assistant", content: assistantText },
      ]);
    } catch (err) {
      const aborted =
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError");
      const assistantText = aborted
        ? "El modelo tardó demasiado. Prueba de nuevo o revisa GEMINI_MODEL / cuota."
        : "No se pudo contactar al servicio de chat.";
      setMessages([...next, { role: "assistant", content: assistantText }]);
      await persistMessages(convId, [
        { role: "assistant", content: assistantText },
      ]);
    } finally {
      window.clearTimeout(timeout);
      setLoading(false);
    }
  }

  async function onDelete(id: string) {
    if (!confirm("¿Eliminar esta conversación?")) return;
    await fetch(`/api/conversations?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    const list = await loadList();
    if (id === conversationId) {
      if (list[0]) await loadMessages(list[0].id);
      else await createConversation();
    }
  }

  function onExport() {
    const payload = {
      agent: agentKey,
      agentLabel,
      conversationId,
      exportedAt: new Date().toISOString(),
      messages: messages.map((m) => ({ role: m.role, content: m.content })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `noesis-chat-${agentKey}-${conversationId?.slice(0, 8) ?? "draft"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const iconBtn =
    "inline-flex size-9 items-center justify-center rounded-md text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)] disabled:opacity-50";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
      <header className="shrink-0 border-b border-[var(--border)] px-4 py-3 sm:px-6">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
              NOESIS · Chat por módulo
            </p>
            <h1 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl">
              {agentLabel}
            </h1>
          </div>
          <div className="flex shrink-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => createConversation()}
              className={iconBtn}
              aria-label="Nuevo chat"
              title="Nuevo chat"
              disabled={bootstrapping || loading}
            >
              <Plus className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={toggleHistory}
              className={cn(
                iconBtn,
                !historyCollapsed &&
                  "bg-[var(--muted)] text-[var(--foreground)]",
              )}
              aria-label={
                historyCollapsed ? "Mostrar historial" : "Ocultar historial"
              }
              aria-expanded={!historyCollapsed}
              title={
                historyCollapsed ? "Mostrar historial" : "Ocultar historial"
              }
            >
              <History className="size-4" aria-hidden />
            </button>
            <button
              type="button"
              onClick={onExport}
              className={iconBtn}
              aria-label="Exportar conversación"
              title="Exportar"
            >
              <Download className="size-4" aria-hidden />
            </button>
            <Link
              href="/inicio"
              className={iconBtn}
              aria-label="Ir al inicio"
              title="Inicio"
            >
              <Home className="size-4" aria-hidden />
            </Link>
          </div>
        </div>

        {/* Historial compacto bajo el nombre del módulo */}
        {!historyCollapsed ? (
          <div className="mt-3 max-h-28 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--muted)]/25">
            <div className="sticky top-0 z-10 border-b border-[var(--border)]/70 bg-[color-mix(in_srgb,var(--background)_88%,transparent)] px-2 py-1.5 backdrop-blur-sm">
              <p className="text-[0.65rem] font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                Historial
              </p>
            </div>
            <ul className="divide-y divide-[var(--border)]/50">
              {conversations.map((c) => (
                <li key={c.id} className="flex items-stretch gap-0.5 px-1 py-0.5">
                  <button
                    type="button"
                    onClick={() => loadMessages(c.id)}
                    className={cn(
                      "min-w-0 flex-1 rounded px-2 py-1.5 text-left text-xs transition-colors",
                      c.id === conversationId
                        ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]",
                    )}
                  >
                    <span className="line-clamp-1">
                      {c.title || "Nueva conversación"}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDelete(c.id)}
                    className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-[var(--muted-foreground)] opacity-70 hover:bg-[var(--muted)] hover:opacity-100"
                    aria-label="Eliminar conversación"
                    title="Eliminar"
                  >
                    <Trash2 className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
              {!conversations.length && !bootstrapping ? (
                <li className="px-3 py-2 text-xs text-[var(--muted-foreground)]">
                  Sin historial aún
                </li>
              ) : null}
            </ul>
          </div>
        ) : null}
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-6 sm:px-6">
        {bootstrapping ? (
          <p className="text-sm text-[var(--muted-foreground)]">
            Cargando conversación…
          </p>
        ) : (
          messages.map((m, i) => (
            <div
              key={m.id ?? `${m.role}-${i}`}
              className={
                m.role === "user"
                  ? "ml-auto max-w-[min(85%,36rem)] rounded-lg bg-[var(--primary)] px-4 py-3 text-sm text-[var(--primary-foreground)] whitespace-pre-wrap"
                  : "max-w-[min(85%,36rem)] rounded-lg bg-[var(--muted)] px-4 py-3"
              }
            >
              {m.role === "assistant" ? (
                <MarkdownMessage content={m.content} />
              ) : (
                m.content
              )}
            </div>
          ))
        )}
        {loading ? (
          <p className="text-sm text-[var(--muted-foreground)]">Pensando…</p>
        ) : null}
        <div ref={bottomRef} className="h-px w-full shrink-0" aria-hidden />
      </div>

      <div className="sticky bottom-0 z-20 shrink-0 border-t border-[var(--border)] bg-[var(--background)]/95 backdrop-blur-sm">
        <form
          onSubmit={onSend}
          className="flex items-end gap-2 p-3 sm:gap-3 sm:p-4"
        >
          <div className="relative shrink-0" ref={presetsRef}>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={loading || bootstrapping || !presets.length}
              onClick={() => setPresetsOpen((o) => !o)}
              className="gap-1.5 px-2 sm:px-3"
              aria-expanded={presetsOpen}
              aria-haspopup="menu"
              aria-label="Sugerencias"
              title="Sugerencias"
            >
              <Lightbulb className="size-3.5" aria-hidden />
              <span className="hidden sm:inline">Sugerencias</span>
            </Button>
            {presetsOpen ? (
              <div
                role="menu"
                className="absolute bottom-full left-0 z-30 mb-2 w-[min(20rem,calc(100vw-2rem))] rounded-md border border-[var(--border)] bg-[var(--background)] p-1 shadow-lg"
              >
                {presets.map((p) => (
                  <button
                    key={p}
                    type="button"
                    role="menuitem"
                    disabled={loading || bootstrapping}
                    onClick={() => onSend(undefined, p)}
                    className="block w-full rounded-md px-3 py-2 text-left text-xs text-[var(--foreground)] hover:bg-[var(--muted)] disabled:opacity-50"
                  >
                    {p}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Escribe un mensaje…"
            className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]"
            disabled={loading || bootstrapping}
            aria-label="Mensaje"
          />
          <Button
            type="submit"
            disabled={loading || bootstrapping}
            className="shrink-0"
          >
            {loading ? "…" : "Enviar"}
          </Button>
        </form>
      </div>
    </div>
  );
}
