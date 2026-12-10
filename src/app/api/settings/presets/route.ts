import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  getAppSession,
  sessionHasPermission,
} from "@/lib/auth/session";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import { getDb } from "@/lib/db/client";
import { modulePromptPresets } from "@/lib/db/schema";
import { MODULE_PROMPTS } from "@/lib/modules/prompts";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";

function defaultsForAgent(agent: string): string[] {
  return MODULE_PROMPTS[agent] ?? MODULE_PROMPTS.general ?? [];
}

/** List presets for all known agents (stored overlay + defaults). */
export async function GET(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const agentFilter = req.nextUrl.searchParams.get("agent")?.trim();

  const db = getDb();
  const stored = await db
    .select()
    .from(modulePromptPresets)
    .where(
      agentFilter
        ? and(
            eq(modulePromptPresets.tenantId, tenantId),
            eq(modulePromptPresets.agent, agentFilter),
          )
        : eq(modulePromptPresets.tenantId, tenantId),
    );

  const byAgent = new Map(stored.map((r) => [r.agent, r.prompts ?? []]));
  const agents = agentFilter
    ? [agentFilter]
    : Array.from(
        new Set([...Object.keys(MODULE_PROMPTS), ...byAgent.keys()]),
      ).sort();

  const presets = agents.map((agent) => {
    const custom = byAgent.get(agent);
    return {
      agent,
      prompts: custom?.length ? custom : defaultsForAgent(agent),
      isCustom: Boolean(custom?.length),
      defaults: defaultsForAgent(agent),
    };
  });

  return NextResponse.json({ tenantId, presets });
}

/** Upsert prompts for one agent. Body: { agent, prompts: string[] } */
export async function PUT(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (
    !sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE) &&
    !sessionHasPermission(session, PERMISSIONS.MEMBERS_MANAGE)
  ) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const body = (await req.json().catch(() => null)) as {
    agent?: string;
    prompts?: string[];
  } | null;

  const agent = body?.agent?.trim();
  if (!agent) {
    return NextResponse.json({ error: "agent requerido" }, { status: 400 });
  }
  const prompts = (body?.prompts ?? [])
    .map((p) => String(p).trim())
    .filter(Boolean)
    .slice(0, 20);

  const db = getDb();
  const existing = await db.query.modulePromptPresets.findFirst({
    where: and(
      eq(modulePromptPresets.tenantId, tenantId),
      eq(modulePromptPresets.agent, agent),
    ),
  });
  const now = new Date();
  if (!existing) {
    await db.insert(modulePromptPresets).values({
      id: randomUUID(),
      tenantId,
      agent,
      prompts,
      updatedByUserId: session.userId,
      createdAt: now,
      updatedAt: now,
    });
  } else {
    await db
      .update(modulePromptPresets)
      .set({
        prompts,
        updatedByUserId: session.userId,
        updatedAt: now,
      })
      .where(eq(modulePromptPresets.id, existing.id));
  }

  return NextResponse.json({
    ok: true,
    agent,
    prompts,
    isCustom: prompts.length > 0,
  });
}

/** Reset one agent to defaults. */
export async function DELETE(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (
    !sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE) &&
    !sessionHasPermission(session, PERMISSIONS.MEMBERS_MANAGE)
  ) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const agent = req.nextUrl.searchParams.get("agent")?.trim();
  if (!agent) {
    return NextResponse.json({ error: "agent requerido" }, { status: 400 });
  }
  const db = getDb();
  await db
    .delete(modulePromptPresets)
    .where(
      and(
        eq(modulePromptPresets.tenantId, tenantId),
        eq(modulePromptPresets.agent, agent),
      ),
    );
  return NextResponse.json({
    ok: true,
    agent,
    prompts: defaultsForAgent(agent),
    isCustom: false,
  });
}
