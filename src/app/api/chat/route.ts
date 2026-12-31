import { NextRequest, NextResponse } from "next/server";
import { generateText, stepCountIs } from "ai";
import { google } from "@ai-sdk/google";
import { isGeminiConfigured } from "@/lib/env";
import { getAppSession } from "@/lib/auth/session";
import { createTenantTools } from "@/modules/ai/tools";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import { accountingChatGuidance } from "@/modules/accounting/functions";

/**
 * Conversational AI (Spanish) with tool-calling over Postgres mirrors.
 * Loyverse is never called from tools — only via sync jobs / manual sync.
 * Requires authenticated session (middleware + session check).
 */
export async function POST(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json(
      {
        role: "assistant",
        content: "Debes iniciar sesión para usar el chat.",
        status: "unauthorized",
      },
      { status: 401 },
    );
  }

  const body = (await req.json().catch(() => null)) as {
    messages?: { role: string; content: string }[];
    tenantId?: string | null;
    agent?: string | null;
    conversationId?: string | null;
  } | null;

  const messages = (body?.messages ?? []).filter(
    (m) => m?.content && String(m.content).trim().length > 0,
  );
  const agent = body?.agent?.trim() || "general";

  // PAT demo mirrors under LOCAL_TENANT_ID; OAuth uses session tenant.
  const tenantId =
    body?.tenantId?.trim() ||
    resolveDataTenantId(session.tenantId) ||
    session.tenantId;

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

  const { getTenantSetting, TENANT_SETTING_KEYS } = await import(
    "@/modules/settings/tenant-settings"
  );
  const storedModel = await getTenantSetting(
    tenantId,
    TENANT_SETTING_KEYS.AI_GEMINI_MODEL,
  );
  const modelId =
    (typeof storedModel === "string" && storedModel.trim()) ||
    process.env.GEMINI_MODEL?.trim() ||
    "gemini-3.1-pro-preview";

  try {
    const result = await generateText({
      model: google(modelId),
      system: [
        "Eres NOESIS, asistente ERP de negocio. Responde en español.",
        `Contexto de módulo/agente activo: ${agent}.`,
        "Usa las herramientas para hechos de ventas, inventario, productos, clientes, empleados, proveedores, datos manuales o sync.",
        "Las herramientas leen SOLO mirrors/manual en Postgres (no Loyverse en caliente).",
        "Si el mirror está vacío, indica que hay que ejecutar sync.",
        "Nunca inventes cifras de ventas o inventario.",
        ...(agent === "contabilidad" ? [accountingChatGuidance()] : []),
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
      conversationId: body?.conversationId ?? null,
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
