"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { Button } from "@/components/ui/button";
import { getModuleByAgent } from "@/lib/modules/catalog";

type Msg = { role: "user" | "assistant"; content: string };

function ChatInner({ agent }: { agent: string }) {
  const mod = getModuleByAgent(agent);
  const agentLabel = mod?.name ?? "General";
  const greeting = mod
    ? `Hola. Soy el agente de ${mod.name} en NOESIS. ${mod.short}. Cuando conectes Loyverse y configures Gemini, podré ayudarte con datos reales.`
    : "Hola. Soy NOESIS. Cuando conectes Loyverse y configures Gemini, podré consultar ventas e inventario de tu negocio.";

  const [messages, setMessages] = useState<Msg[]>([
    { role: "assistant", content: greeting },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);

  async function onSend(e: React.FormEvent) {
    e.preventDefault();
    const text = input.trim();
    if (!text || loading) return;

    const next: Msg[] = [...messages, { role: "user", content: text }];
    setMessages(next);
    setInput("");
    setLoading(true);

    const controller = new AbortController();
    const timeout = window.setTimeout(() => controller.abort(), 25_000);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          messages: next,
          tenantId: null,
          agent,
        }),
      });

      const contentType = res.headers.get("content-type") ?? "";
      if (contentType.includes("application/json")) {
        const data = (await res.json()) as { content?: string };
        setMessages([
          ...next,
          {
            role: "assistant",
            content:
              data.content ??
              "El chat aún no está conectado. Revisa las variables de entorno.",
          },
        ]);
      } else {
        const textBody = await res.text();
        setMessages([
          ...next,
          {
            role: "assistant",
            content: textBody || "Sin respuesta del modelo.",
          },
        ]);
      }
    } catch (err) {
      const aborted =
        (err instanceof DOMException && err.name === "AbortError") ||
        (err instanceof Error && err.name === "AbortError");
      setMessages([
        ...next,
        {
          role: "assistant",
          content: aborted
            ? "El modelo tardó demasiado (25s). Prueba de nuevo o revisa GEMINI_MODEL / cuota de Gemini."
            : "No se pudo contactar al servicio de chat.",
        },
      ]);
    } finally {
      window.clearTimeout(timeout);
      setLoading(false);
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="shrink-0 border-b border-[var(--border)] px-4 py-4 sm:px-6">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <p className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
              NOESIS · Chat
            </p>
            <h1 className="font-[family-name:var(--font-display)] text-xl sm:text-2xl">
              {agentLabel}
            </h1>
            <p className="mt-0.5 text-sm text-[var(--muted-foreground)]">
              Contexto:{" "}
              <code className="rounded bg-[var(--muted)] px-1.5 py-0.5 text-xs">
                agent={agent}
              </code>
            </p>
          </div>
          <Link
            href="/inicio"
            className="text-sm text-[var(--brand)] underline-offset-2 hover:underline"
          >
            Volver al inicio
          </Link>
        </div>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto px-4 py-6 sm:px-6">
        {messages.map((m, i) => (
          <div
            key={`${m.role}-${i}`}
            className={
              m.role === "user"
                ? "ml-auto max-w-[min(80%,36rem)] rounded-lg bg-[var(--primary)] px-4 py-3 text-sm text-[var(--primary-foreground)]"
                : "max-w-[min(80%,36rem)] rounded-lg bg-[var(--muted)] px-4 py-3 text-sm"
            }
          >
            {m.content}
          </div>
        ))}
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
          disabled={loading}
          aria-label="Mensaje"
        />
        <Button type="submit" disabled={loading} className="shrink-0">
          {loading ? "…" : "Enviar"}
        </Button>
      </form>
    </div>
  );
}

function ChatFromQuery() {
  const searchParams = useSearchParams();
  const agent = searchParams.get("agent")?.trim() || "general";
  return <ChatInner key={agent} agent={agent} />;
}

export default function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--muted-foreground)]">
          Cargando chat…
        </div>
      }
    >
      <ChatFromQuery />
    </Suspense>
  );
}
