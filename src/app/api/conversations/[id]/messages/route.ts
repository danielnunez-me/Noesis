import { NextRequest, NextResponse } from "next/server";
import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { getAppSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { conversations, messages } from "@/lib/db/schema";

type Ctx = { params: Promise<{ id: string }> };

async function loadOwnedConversation(id: string, userId: string, tenantId: string) {
  const db = getDb();
  return db.query.conversations.findFirst({
    where: and(
      eq(conversations.id, id),
      eq(conversations.userId, userId),
      eq(conversations.tenantId, tenantId),
    ),
  });
}

export async function GET(_req: NextRequest, ctx: Ctx) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const conv = await loadOwnedConversation(id, session.userId, session.tenantId);
  if (!conv) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }
  const db = getDb();
  const rows = await db
    .select({
      id: messages.id,
      role: messages.role,
      content: messages.content,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(eq(messages.conversationId, id))
    .orderBy(asc(messages.createdAt));

  return NextResponse.json({
    conversation: {
      id: conv.id,
      title: conv.title,
      moduleAgent: conv.moduleAgent,
    },
    messages: rows,
  });
}

export async function POST(req: NextRequest, ctx: Ctx) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  const { id } = await ctx.params;
  const conv = await loadOwnedConversation(id, session.userId, session.tenantId);
  if (!conv) {
    return NextResponse.json({ error: "No encontrado" }, { status: 404 });
  }

  const body = (await req.json().catch(() => null)) as {
    messages?: { role: string; content: string }[];
  } | null;

  const batch = (body?.messages ?? []).filter(
    (m) => m?.content && String(m.content).trim().length > 0,
  );
  if (!batch.length) {
    return NextResponse.json({ error: "messages vacío" }, { status: 400 });
  }

  const db = getDb();
  const now = new Date();
  const inserted: string[] = [];
  for (const m of batch) {
    const mid = randomUUID();
    await db.insert(messages).values({
      id: mid,
      tenantId: session.tenantId,
      conversationId: id,
      role: m.role,
      content: m.content,
      createdAt: now,
    });
    inserted.push(mid);
  }
  await db
    .update(conversations)
    .set({ updatedAt: now })
    .where(eq(conversations.id, id));

  return NextResponse.json({ ok: true, ids: inserted });
}
