import { NextRequest, NextResponse } from "next/server";
import { eq } from "drizzle-orm";
import {
  AuthRequiredError,
  canManageMembers,
  getAppSession,
} from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { memberships, roles, user } from "@/lib/db/schema";
import type { SystemRoleKey } from "@/lib/db/schema/rbac";
import { SYSTEM_ROLE_KEYS } from "@/lib/db/schema/rbac";
import {
  assignMembership,
  createUserWithPassword,
} from "@/modules/rbac/bootstrap";

export async function GET() {
  try {
    const session = await getAppSession();
    if (!session) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }
    if (!canManageMembers(session)) {
      return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
    }

    const db = getDb();
    const rows = await db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt,
        membershipId: memberships.id,
        roleId: memberships.roleId,
        roleKey: roles.key,
        roleName: roles.name,
      })
      .from(memberships)
      .innerJoin(user, eq(memberships.userId, user.id))
      .leftJoin(roles, eq(memberships.roleId, roles.id))
      .where(eq(memberships.tenantId, session.tenantId));

    return NextResponse.json({ users: rows, tenantId: session.tenantId });
  } catch (err) {
    const message = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getAppSession();
    if (!session) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }
    if (!canManageMembers(session)) {
      return NextResponse.json(
        {
          error:
            "Solo Owner/Admin (members.manage) pueden crear usuarios. No hay registro público.",
        },
        { status: 403 },
      );
    }

    const body = (await req.json().catch(() => null)) as {
      email?: string;
      name?: string;
      password?: string;
      roleKey?: string;
    } | null;

    const email = body?.email?.trim().toLowerCase();
    const name = body?.name?.trim();
    const password = body?.password;
    const roleKey = (body?.roleKey ?? "cashier") as SystemRoleKey;

    if (!email || !name || !password) {
      return NextResponse.json(
        { error: "email, name y password son obligatorios" },
        { status: 400 },
      );
    }
    if (password.length < 8) {
      return NextResponse.json(
        { error: "password mínimo 8 caracteres" },
        { status: 400 },
      );
    }
    if (!SYSTEM_ROLE_KEYS.includes(roleKey) || roleKey === "custom") {
      return NextResponse.json(
        { error: "roleKey inválido" },
        { status: 400 },
      );
    }
    // Only owner can create another owner
    if (roleKey === "owner" && session.roleKey !== "owner") {
      return NextResponse.json(
        { error: "Solo el propietario puede asignar rol owner" },
        { status: 403 },
      );
    }

    const { userId } = await createUserWithPassword({ email, name, password });
    const { membershipId } = await assignMembership({
      tenantId: session.tenantId,
      userId,
      roleKey,
    });

    return NextResponse.json({
      ok: true,
      userId,
      membershipId,
      email,
      roleKey,
    });
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }
    const message = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
