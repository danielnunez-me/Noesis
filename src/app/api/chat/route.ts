import { NextRequest, NextResponse } from "next/server";
import { generateText, stepCountIs } from "ai";
import { google } from "@ai-sdk/google";
import {
  isGeminiConfigured,
  isLoyversePatConfigured,
} from "@/lib/env";
import { createTenantTools } from "@/modules/ai/tools";
import { LOCAL_TENANT_ID } from "@/modules/sync/ensure-local-connection";

/**
 * Conversational AI (Spanish) with tool-calling over Postgres mirrors.
 * Loyverse is never called from tools — only via sync jobs / manual sync.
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
  const agent = body?.agent?.trim() || "general";

  // Prefer explicit tenant; for local PAT demo use stable local tenant.
  const tenantId =
    body?.tenantId ??
    (isLoyversePatConfigured() ? LOCAL_TENANT_ID : null);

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

  const modelId =
    process.env.GEMINI_MODEL?.trim() || "gemini-3.1-pro-preview";

  try {
    const result = await generateText({
      model: google(modelId),
      system: [
        "Eres NOESIS, asistente ERP de negocio. Responde en español.",
        `Contexto de módulo/agente activo: ${agent}.`,
        "Usa las herramientas para hechos de ventas, inventario o sync.",
        "Las herramientas leen SOLO mirrors en Postgres (no Loyverse en caliente).",
        "Si el mirror está vacío, indica que hay que ejecutar sync.",
        "Nunca inventes cifras de ventas o inventario.",
      ].join(" "),
      messages: messages.map((m) => ({
        role: m.role as "user" | "assistant" | "system",
        content: m.content,
      })),
      tools: createTenantTools(tenantId),
      stopWhen: stepCountIs(5),
      maxRetries: 1,
    });

    const text = result.text?.trim();
    if (!text) {
      return NextResponse.json({
        role: "assistant",
        content:
          "Gemini no devolvió texto. Revisa GEMINI_MODEL / cuota, o si el modelo solo emitió tool-calls.",
        status: "empty",
        model: modelId,
        steps: result.steps?.length ?? 0,
      });
    }

    return NextResponse.json({
      role: "assistant",
      content: text,
      status: "ok",
      model: modelId,
      tenantId,
      steps: result.steps?.length ?? 0,
    });
  } catch (err) {
    const detail = err instanceof Error ? err.message : "error desconocido";
    const billing =
      /402|prepayment|credits? (are )?depleted|billing/i.test(detail);
    return NextResponse.json(
      {
        role: "assistant",
        content: billing
          ? `Gemini rechazó la clave (créditos/prepago agotados o facturación). Revisa AI Studio / billing y rota la clave. Modelo: ${modelId}.`
          : `No se pudo completar Gemini (${modelId}): ${detail}`,
        status: billing ? "billing" : "error",
      },
      { status: 502 },
    );
  }
}
