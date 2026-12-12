import { NextRequest, NextResponse } from "next/server";
import {
  getAppSession,
  sessionHasPermission,
} from "@/lib/auth/session";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import {
  isGeminiConfigured,
  isLoyverseConfigured,
  isLoyversePatConfigured,
  env,
} from "@/lib/env";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import {
  TENANT_SETTING_KEYS,
  getTenantSetting,
  upsertTenantSetting,
} from "@/modules/settings/tenant-settings";

const DEFAULT_GEMINI_MODEL = "gemini-3.1-pro-preview";

export async function GET() {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const tenantId = resolveDataTenantId(session.tenantId);
  const storedModel = await getTenantSetting(
    tenantId,
    TENANT_SETTING_KEYS.AI_GEMINI_MODEL,
  );
  const messagingNotes = await getTenantSetting(
    tenantId,
    TENANT_SETTING_KEYS.MESSAGING_NOTES,
  );

  const envModel = process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
  const model =
    typeof storedModel === "string" && storedModel.trim()
      ? storedModel.trim()
      : envModel;

  return NextResponse.json({
    categories: [
      { id: "pos", label: "POS" },
      { id: "ai", label: "IA" },
      { id: "messaging", label: "Mensajería" },
      { id: "other", label: "Otros" },
    ],
    integrations: {
      loyverse: {
        id: "loyverse",
        category: "pos",
        name: "Loyverse",
        oauthConfigured: isLoyverseConfigured(),
        patConfigured: isLoyversePatConfigured(),
        redirectUri: env.loyverse.redirectUri,
        scopes: env.loyverse.scopes,
        /** Connection status is independent of editable display config. */
        connectionPreserved: true,
      },
      gemini: {
        id: "gemini",
        category: "ai",
        name: "Google Gemini",
        configured: isGeminiConfigured(),
        model,
        envModel,
        hasTenantOverride:
          typeof storedModel === "string" && Boolean(storedModel.trim()),
      },
      messaging: {
        id: "messaging",
        category: "messaging",
        name: "Canales de mensajería",
        notes:
          typeof messagingNotes === "string"
            ? messagingNotes
            : "Próximamente: WhatsApp / Telegram. Guarda notas internas sin afectar otras integraciones.",
        connected: false,
      },
    },
    canEdit: sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE) ||
      sessionHasPermission(session, PERMISSIONS.POS_CONNECT) ||
      session.roleKey === "owner" ||
      session.roleKey === "admin",
  });
}

export async function PATCH(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const canEdit =
    sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE) ||
    sessionHasPermission(session, PERMISSIONS.POS_CONNECT) ||
    session.roleKey === "owner" ||
    session.roleKey === "admin";
  if (!canEdit) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }

  const body = (await req.json().catch(() => null)) as {
    geminiModel?: string;
    messagingNotes?: string;
  } | null;

  const tenantId = resolveDataTenantId(session.tenantId);

  if (typeof body?.geminiModel === "string") {
    const model = body.geminiModel.trim();
    if (!model) {
      return NextResponse.json(
        { error: "Modelo Gemini no puede estar vacío" },
        { status: 400 },
      );
    }
    await upsertTenantSetting({
      tenantId,
      key: TENANT_SETTING_KEYS.AI_GEMINI_MODEL,
      value: model,
    });
  }

  if (typeof body?.messagingNotes === "string") {
    await upsertTenantSetting({
      tenantId,
      key: TENANT_SETTING_KEYS.MESSAGING_NOTES,
      value: body.messagingNotes.trim(),
    });
  }

  return NextResponse.json({ ok: true });
}
