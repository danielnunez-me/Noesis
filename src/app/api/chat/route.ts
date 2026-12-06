import { NextRequest, NextResponse } from "next/server";
import { generateText } from "ai";
import { google } from "@ai-sdk/google";
import { isGeminiConfigured } from "@/lib/env";
import { createTenantTools } from "@/modules/ai/tools";

/**
 * Conversational AI (Spanish).
 * Uses Vercel AI SDK + Google Gemini when GOOGLE_GENERATIVE_AI_API_KEY is set.
 * Uses generateText (not stream) so failures return clear JSON instead of empty bodies.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => null)) as {
    messages?: { role: string; content: string }[];
    tenantId?: string | null;
    agent?: string | null;
  } | null;

  const messages = (body?.messages ?? []).filter(
    (m) => m?.content && String(m.content).trim().length > 0,
  );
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

  if (messages.length === 0) {
    return NextResponse.json(
      {
        role: "assistant",
        content: "Envía un mensaje para comenzar.",
        status: "error",
      },
      { status: 400 },
    );
  }

  const modelId = process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";

  try {
    const result = await generateText({
      model: google(modelId),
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
      maxRetries: 1,
    });

    const text = result.text?.trim();
    if (!text) {
      return NextResponse.json({
        role: "assistant",
        content:
          "Gemini no devolvió texto. Revisa el modelo (GEMINI_MODEL) o la cuota de la API.",
        status: "empty",
      });
    }

    return NextResponse.json({
      role: "assistant",
      content: text,
      status: "ok",
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "error desconocido";
    return NextResponse.json(
      {
        role: "assistant",
        content: `No se pudo completar Gemini (${modelId}): ${detail}`,
        status: "error",
      },
      { status: 502 },
    );
  }
}
