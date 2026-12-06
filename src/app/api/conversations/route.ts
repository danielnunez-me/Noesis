import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { and, desc, eq } from "drizzle-orm";
import { getAppSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { conversations, messages } from "@/lib/db/schema";
import { getModuleByAgent } from "@/lib/modules/catalog";

export async function GET(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const agent = req.nextUrl.searchParams.get("agent")?.trim() || "general";
  const db = getDb();
  const rows = await db
    .select({
      id: conversations.id,
      title: conversations.title,
      moduleAgent: conversations.moduleAgent,
      updatedAt: conversations.updatedAt,
      createdAt: conversations.createdAt,
    })
    .from(conversations)
    .where(
      and(
        eq(conversations.userId, session.userId),
        eq(conversations.tenantId, session.tenantId),
        eq(conversations.moduleAgent, agent),
      ),
    )
    .orderBy(desc(conversations.updatedAt))
    .limit(50);

  return NextResponse.json({ conversations: rows, agent });
}

export async function POST(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const body = (await req.json().catch(() => null)) as {
    agent?: string;
    title?: string;
  } | null;
  const agent = body?.agent?.trim() || "general";
  const mod = getModuleByAgent(agent);
  const title =
    body?.title?.trim() ||
    (mod ? `Chat · ${mod.name}` : "Nueva conversación");

  const db = getDb();
  const id = randomUUID();
  const now = new Date();
  await db.insert(conversations).values({
    id,
    tenantId: session.tenantId,
    userId: session.userId,
    moduleAgent: agent,
    title,
    createdAt: now,
    updatedAt: now,
  });

  return NextResponse.json({ ok: true, id, title, agent });
}

export async function DELETE(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const id = req.nextUrl.searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "id requerido" }, { status: 400 });
  }
  const db = getDb();
  const row = await db.query.conversations.findFirst({
    where: eq(conversations.id, id),
  });
  if (
    !row ||
    row.userId !== session.userId ||
    row.tenantId !== session.tenantId
  ) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
  await db.delete(messages).where(eq(messages.conversationId, id));
  await db.delete(conversations).where(eq(conversations.id, id));
  return NextResponse.json({ ok: true });
}
