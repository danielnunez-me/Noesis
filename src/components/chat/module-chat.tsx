"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Download, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getModuleByAgent } from "@/lib/modules/catalog";
import { promptsForAgent } from "@/lib/modules/prompts";

type Msg = { id?: string; role: "user" | "assistant"; content: string };
type ConvSummary = {
  id: string;
  title: string | null;
  moduleAgent: string;
  updatedAt: string;
};

export function ModuleChat({ agent }: { agent: string }) {
  const mod = getModuleByAgent(agent);
  const agentLabel = mod?.name ?? "General";
  const greeting = mod
    ? `Hola. Soy el agente de ${mod.name} en NOESIS. ${mod.short}. Puedo consultar mirrors de Postgres (Loyverse sync) y datos manuales.`
    : "Hola. Soy NOESIS. Pregunta por ventas, inventario, clientes o el estado de sync.";

  const presets = promptsForAgent(agent, mod);
  const [conversations, setConversations] = useState<ConvSummary[]>([]);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [messages, setMessages] = useState<Msg[]>([
    { role: "assistant", content: greeting },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const [bootstrapping, setBootstrapping] = useState(true);
  const scrollRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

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
      `/api/conversations?agent=${encodeURIComponent(agent)}`,
    );
    if (!res.ok) return [];
    const data = (await res.json()) as { conversations?: ConvSummary[] };
    const list = data.conversations ?? [];
    setConversations(list);
    return list;
  }, [agent]);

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
        rows.length
          ? rows
          : [{ role: "assistant", content: greeting }],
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
      body: JSON.stringify({ agent }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { id?: string };
    if (!data.id) return null;
    await loadList();
    setConversationId(data.id);
    setMessages([{ role: "assistant", content: greeting }]);
    return data.id;
  }, [agent, greeting, loadList]);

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
  }, [agent, loadList, loadMessages, createConversation]);

  async function persistMessages(
    convId: string,
    batch: { role: string; content: string }[],
  ) {
    await fetch(`/api/conversations/${convId}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ messages: batch }),
    });
    await loadList();
  }

  async function onSend(e?: React.FormEvent, preset?: string) {
    e?.preventDefault();
    const text = (preset ?? input).trim();
    if (!text || loading) return;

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
          agent,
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
      agent,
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
    a.download = `noesis-chat-${agent}-${conversationId?.slice(0, 8) ?? "draft"}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col md:flex-row">
      <aside className="flex max-h-40 shrink-0 flex-col border-b border-[var(--border)] md:max-h-none md:w-56 md:border-b-0 md:border-r">
        <div className="flex items-center justify-between gap-2 px-3 py-3">
          <p className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
            Historial
          </p>
          <button
            type="button"
            onClick={() => createConversation()}
            className="inline-flex size-8 items-center justify-center rounded-md hover:bg-[var(--muted)]"
            aria-label="Nueva conversación"
            title="Nueva conversación"
          >
            <Plus className="size-4" />
          </button>
        </div>
        <ul className="flex-1 space-y-0.5 overflow-y-auto px-2 pb-3">
          {conversations.map((c) => (
            <li key={c.id} className="group flex items-stretch gap-1">
              <button
                type="button"
                onClick={() => loadMessages(c.id)}
                className={`min-w-0 flex-1 rounded-md px-2 py-2 text-left text-xs transition-colors ${
                  c.id === conversationId
                    ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
                    : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                }`}
              >
                <span className="line-clamp-2">
                  {c.title || "Conversación"}
                </span>
              </button>
              <button
                type="button"
                onClick={() => onDelete(c.id)}
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-md opacity-60 hover:bg-[var(--muted)] hover:opacity-100"
                aria-label="Eliminar conversación"
              >
                <Trash2 className="size-3.5" />
              </button>
            </li>
          ))}
          {!conversations.length && !bootstrapping ? (
            <li className="px-2 py-2 text-xs text-[var(--muted-foreground)]">
              Sin historial aún
            </li>
          ) : null}
        </ul>
      </aside>

      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="shrink-0 border-b border-[var(--border)] px-4 py-3 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                NOESIS · Chat por módulo
              </p>
              <h1 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl">
                {agentLabel}
              </h1>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onExport}
                className="gap-1.5"
              >
                <Download className="size-3.5" />
                Exportar
              </Button>
              <Link
                href="/inicio"
                className="text-sm text-[var(--brand)] underline-offset-2 hover:underline"
              >
                Inicio
              </Link>
            </div>
          </div>
          {presets.length ? (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {presets.map((p) => (
                <button
                  key={p}
                  type="button"
                  disabled={loading || bootstrapping}
                  onClick={() => onSend(undefined, p)}
                  className="shrink-0 rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-3 py-1.5 text-left text-xs text-[var(--foreground)] transition hover:bg-[var(--muted)] disabled:opacity-50"
                >
                  {p}
                </button>
              ))}
            </div>
          ) : null}
        </header>

        <div
          ref={scrollRef}
          className="flex-1 space-y-4 overflow-y-auto overscroll-contain px-4 py-6 sm:px-6"
        >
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
                    ? "ml-auto max-w-[min(80%,36rem)] rounded-lg bg-[var(--primary)] px-4 py-3 text-sm text-[var(--primary-foreground)]"
                    : "max-w-[min(80%,36rem)] rounded-lg bg-[var(--muted)] px-4 py-3 text-sm whitespace-pre-wrap"
                }
              >
                {m.content}
              </div>
            ))
          )}
          {loading ? (
            <p className="text-sm text-[var(--muted-foreground)]">
              Pensando…
            </p>
          ) : null}
          <div ref={bottomRef} className="h-px w-full" aria-hidden />
        </div>

        <form
          onSubmit={onSend}
          className="flex shrink-0 gap-2 border-t border-[var(--border)] p-3 sm:gap-3 sm:p-4"
        >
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
