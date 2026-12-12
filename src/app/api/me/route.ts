import { NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import {
  getAppSession,
  sessionHasPermission,
} from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { account, profiles, user } from "@/lib/db/schema";
import {
  PERMISSIONS,
  PERMISSION_LABELS,
  ROLE_LABELS,
  type PermissionKey,
} from "@/modules/rbac/permissions";
import { getRoleLabel } from "@/modules/rbac/bootstrap";

export async function GET() {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  const permissionKeys = Object.values(PERMISSIONS) as PermissionKey[];
  const granted = permissionKeys.filter((p) =>
    sessionHasPermission(session, p),
  );

  const roleLabel =
    session.roleLabel ??
    (await getRoleLabel(session.tenantId, session.roleKey).catch(() => {
      const preset =
        session.roleKey in ROLE_LABELS
          ? ROLE_LABELS[session.roleKey as keyof typeof ROLE_LABELS]
          : null;
      return preset ?? session.roleKey;
    }));

  return NextResponse.json({
    userId: session.userId,
    email: session.email,
    name: session.name,
    tenantId: session.tenantId,
    roleKey: session.roleKey,
    roleLabel,
    permissions: granted,
    permissionLabels: Object.fromEntries(
      granted.map((k) => [k, PERMISSION_LABELS[k]]),
    ),
    can: {
      membersManage: sessionHasPermission(session, PERMISSIONS.MEMBERS_MANAGE),
      settingsManage: sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE),
      dataManage: sessionHasPermission(session, PERMISSIONS.DATA_MANAGE),
      chatUse: sessionHasPermission(session, PERMISSIONS.CHAT_USE),
      posSync: sessionHasPermission(session, PERMISSIONS.POS_SYNC),
      posConnect: sessionHasPermission(session, PERMISSIONS.POS_CONNECT),
      posWrite: sessionHasPermission(session, PERMISSIONS.POS_WRITE),
    },
    roleDefaults: granted,
  });
}

export async function PATCH(req: Request) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }

  let body: {
    name?: string;
    email?: string;
    password?: string;
  };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "JSON inválido" }, { status: 400 });
  }

  const db = getDb();
  const userId = session.userId;
  const now = new Date();
  let name = session.name;
  let email = session.email;

  try {
    if (typeof body.name === "string") {
      const next = body.name.trim();
      if (!next) {
        return NextResponse.json(
          { error: "El nombre no puede estar vacío" },
          { status: 400 },
        );
      }
      name = next;
      await db
        .update(user)
        .set({ name, updatedAt: now })
        .where(eq(user.id, userId));
      await db
        .update(profiles)
        .set({ name, updatedAt: now })
        .where(eq(profiles.id, userId));
    }

    if (typeof body.email === "string") {
      const next = body.email.trim().toLowerCase();
      if (!next || !next.includes("@")) {
        return NextResponse.json({ error: "Email inválido" }, { status: 400 });
      }
      const clash = await db.query.user.findFirst({
        where: eq(user.email, next),
      });
      if (clash && clash.id !== userId) {
        return NextResponse.json(
          { error: `Ya existe un usuario con email ${next}` },
          { status: 400 },
        );
      }
      email = next;
      await db
        .update(user)
        .set({ email, updatedAt: now })
        .where(eq(user.id, userId));
      await db
        .update(profiles)
        .set({ email, updatedAt: now })
        .where(eq(profiles.id, userId));
    }

    if (typeof body.password === "string" && body.password.length > 0) {
      if (body.password.length < 8) {
        return NextResponse.json(
          { error: "La contraseña debe tener mínimo 8 caracteres" },
          { status: 400 },
        );
      }
      const hashed = await hashPassword(body.password);
      const cred = await db.query.account.findFirst({
        where: and(
          eq(account.userId, userId),
          eq(account.providerId, "credential"),
        ),
      });
      if (!cred) {
        return NextResponse.json(
          { error: "Cuenta de contraseña no encontrada" },
          { status: 400 },
        );
      }
      await db
        .update(account)
        .set({ password: hashed, updatedAt: now })
        .where(eq(account.id, cred.id));
    }

    return NextResponse.json({
      ok: true,
      user: { userId, name, email },
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Error al guardar";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
