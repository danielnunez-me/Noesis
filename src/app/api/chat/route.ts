import { NextRequest, NextResponse } from "next/server";
import { streamText } from "ai";
import { google } from "@ai-sdk/google";
import { isGeminiConfigured } from "@/lib/env";
import { createTenantTools } from "@/modules/ai/tools";

/**
 * Conversational AI stub (Spanish).
 * Uses Vercel AI SDK + Google Gemini when GOOGLE_GENERATIVE_AI_API_KEY is set.
 * Without key or sync, returns a clear "not connected" style response.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    messages?: { role: string; content: string }[];
    tenantId?: string | null;
    agent?: string | null;
  } | null;

  const messages = body?.messages ?? [];
  const tenantId = body?.tenantId ?? null;
  const agent = body?.agent?.trim() || "general";

  if (!isGeminiConfigured()) {
    return NextResponse.json({
      role: "assistant",
      content:
        "El chat de IA aún no está conectado. Configura GOOGLE_GENERATIVE_AI_API_KEY (Coolify / .env) y sincroniza Loyverse para consultar ventas e inventario.",
      status: "not_connected",
    });
  }

  try {
    const result = streamText({
      // Prefer current Gemini Flash; override with GEMINI_MODEL if needed.
      model: google(process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash"),
      system: [
        "Eres NOESIS, asistente de negocio. Responde en español.",
        `Contexto de módulo/agente activo: ${agent}.`,
        "Prioriza preguntas relacionadas con ese módulo cuando el usuario no especifique otro tema.",
        "Solo afirma hechos provenientes de herramientas (tools).",
        "Si no hay sync de POS, di claramente que los datos no están conectados.",
        "Nunca inventes cifras de ventas o inventario.",
      ].join(" "),
      messages: messages.map((m) => ({
        role: m.role as "user" | "assistant" | "system",
        content: m.content,
      })),
      tools: createTenantTools(tenantId),
    });

    return result.toTextStreamResponse();
  } catch (err) {
    const detail = err instanceof Error ? err.message : "error desconocido";
    return NextResponse.json(
      {
        role: "assistant",
        content: `No se pudo iniciar Gemini: ${detail}`,
        status: "error",
      },
      { status: 502 },
    );
  }
}
