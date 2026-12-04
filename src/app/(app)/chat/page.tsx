"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

type Msg = { role: "user" | "assistant"; content: string };

export default function ChatPage() {
  const [messages, setMessages] = useState<Msg[]>([
    {
      role: "assistant",
      content:
        "Hola. Soy NOESIS. Cuando conectes Loyverse y configures Gemini, podré consultar ventas e inventario de tu negocio.",
    },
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

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: next, tenantId: null }),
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
    } catch {
      setMessages([
        ...next,
        {
          role: "assistant",
          content: "No se pudo contactar al servicio de chat.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="flex h-screen flex-col">
      <header className="border-b border-[var(--border)] px-6 py-4">
        <h1 className="font-[family-name:var(--font-display)] text-xl">
          Chat
        </h1>
        <p className="text-sm text-[var(--muted-foreground)]">
          Pregunta por ventas, inventario o estado de sincronización
        </p>
      </header>

      <div className="flex-1 space-y-4 overflow-y-auto px-6 py-6">
        {messages.map((m, i) => (
          <div
            key={`${m.role}-${i}`}
            className={
              m.role === "user"
                ? "ml-auto max-w-[80%] rounded-lg bg-[var(--primary)] px-4 py-3 text-sm text-[var(--primary-foreground)]"
                : "max-w-[80%] rounded-lg bg-[var(--muted)] px-4 py-3 text-sm"
            }
          >
            {m.content}
          </div>
        ))}
      </div>

      <form
        onSubmit={onSend}
        className="flex gap-3 border-t border-[var(--border)] p-4"
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Escribe un mensaje…"
          className="flex-1 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--ring)]"
          disabled={loading}
        />
        <Button type="submit" disabled={loading}>
          {loading ? "…" : "Enviar"}
        </Button>
      </form>
    </div>
  );
}
