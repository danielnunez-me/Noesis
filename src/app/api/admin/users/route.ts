import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import {
  AuthRequiredError,
  canManageMembers,
  getAppSession,
} from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import {
  account,
  memberships,
  profiles,
  roles,
  session as authSession,
  user,
} from "@/lib/db/schema";
import {
  assignMembership,
  createUserWithPassword,
  listTenantRoles,
  tenantHasRole,
} from "@/modules/rbac/bootstrap";
import {
  PERMISSIONS,
  PERMISSION_LABELS,
  type PermissionKey,
} from "@/modules/rbac/permissions";

const MEMBERSHIP_STATUSES = ["active", "disabled"] as const;
type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

function permissionCatalog() {
  return (Object.values(PERMISSIONS) as PermissionKey[]).map((key) => ({
    key,
    label: PERMISSION_LABELS[key],
  }));
}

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
    const lastAccess = db
      .select({
        userId: authSession.userId,
        lastAccessAt: sql<Date>`max(${authSession.updatedAt})`.as(
          "last_access_at",
        ),
      })
      .from(authSession)
      .groupBy(authSession.userId)
      .as("last_access");

    const rows = await db
      .select({
        id: user.id,
        name: user.name,
        email: user.email,
        createdAt: user.createdAt,
        membershipId: memberships.id,
        status: memberships.status,
        roleId: memberships.roleId,
        roleKey: roles.key,
        roleName: roles.name,
        lastAccessAt: lastAccess.lastAccessAt,
      })
      .from(memberships)
      .innerJoin(user, eq(memberships.userId, user.id))
      .leftJoin(roles, eq(memberships.roleId, roles.id))
      .leftJoin(lastAccess, eq(lastAccess.userId, user.id))
      .where(eq(memberships.tenantId, session.tenantId));

    const roleList = await listTenantRoles(session.tenantId);

    return NextResponse.json({
      users: rows,
      tenantId: session.tenantId,
      currentUserId: session.userId,
      roles: roleList,
      permissions: permissionCatalog(),
    });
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
            "Solo quienes tienen members.manage pueden crear usuarios. No hay registro público.",
        },
        { status: 403 },
      );
    }

    const body = (await req.json().catch(() => null)) as {
      email?: string;
      name?: string;
      password?: string;
      roleKey?: string;
      status?: string;
    } | null;

    const email = body?.email?.trim().toLowerCase();
    const name = body?.name?.trim();
    const password = body?.password;
    const roleKey = (body?.roleKey ?? "cashier").trim();
    const status = (body?.status ?? "active") as MembershipStatus;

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
    if (!(await tenantHasRole(session.tenantId, roleKey))) {
      return NextResponse.json(
        { error: "roleKey inválido" },
        { status: 400 },
      );
    }
    if (roleKey === "owner" && session.roleKey !== "owner") {
      return NextResponse.json(
        { error: "Solo el propietario puede asignar rol owner" },
        { status: 403 },
      );
    }
    if (!MEMBERSHIP_STATUSES.includes(status)) {
      return NextResponse.json(
        { error: "status inválido (active|disabled)" },
        { status: 400 },
      );
    }

    const { userId } = await createUserWithPassword({ email, name, password });
    const { membershipId } = await assignMembership({
      tenantId: session.tenantId,
      userId,
      roleKey,
    });

    if (status !== "active") {
      const db = getDb();
      await db
        .update(memberships)
        .set({ status, updatedAt: new Date() })
        .where(eq(memberships.id, membershipId));
    }

    return NextResponse.json({
      ok: true,
      userId,
      membershipId,
      email,
      roleKey,
      status,
    });
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }
    const message = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const session = await getAppSession();
    if (!session) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }
    if (!canManageMembers(session)) {
      return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
    }

    const body = (await req.json().catch(() => null)) as {
      userId?: string;
      name?: string;
      email?: string;
      roleKey?: string;
      status?: string;
      password?: string;
    } | null;

    const userId = body?.userId?.trim();
    if (!userId) {
      return NextResponse.json({ error: "userId obligatorio" }, { status: 400 });
    }

    const db = getDb();
    const membership = await db.query.memberships.findFirst({
      where: and(
        eq(memberships.userId, userId),
        eq(memberships.tenantId, session.tenantId),
      ),
    });
    if (!membership) {
      return NextResponse.json(
        { error: "Usuario no pertenece a este tenant" },
        { status: 404 },
      );
    }

    const now = new Date();

    if (typeof body?.name === "string") {
      const name = body.name.trim();
      if (!name) {
        return NextResponse.json(
          { error: "El nombre no puede estar vacío" },
          { status: 400 },
        );
      }
      await db
        .update(user)
        .set({ name, updatedAt: now })
        .where(eq(user.id, userId));
      await db
        .update(profiles)
        .set({ name, updatedAt: now })
        .where(eq(profiles.id, userId));
    }

    if (typeof body?.email === "string") {
      const email = body.email.trim().toLowerCase();
      if (!email || !email.includes("@")) {
        return NextResponse.json(
          { error: "Email inválido" },
          { status: 400 },
        );
      }
      const clash = await db.query.user.findFirst({
        where: eq(user.email, email),
      });
      if (clash && clash.id !== userId) {
        return NextResponse.json(
          { error: `Ya existe un usuario con email ${email}` },
          { status: 400 },
        );
      }
      await db
        .update(user)
        .set({ email, updatedAt: now })
        .where(eq(user.id, userId));
      await db
        .update(profiles)
        .set({ email, updatedAt: now })
        .where(eq(profiles.id, userId));
    }

    if (typeof body?.password === "string" && body.password.length > 0) {
      if (body.password.length < 8) {
        return NextResponse.json(
          { error: "password mínimo 8 caracteres" },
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

    if (typeof body?.status === "string") {
      const status = body.status as MembershipStatus;
      if (!MEMBERSHIP_STATUSES.includes(status)) {
        return NextResponse.json(
          { error: "status inválido (active|disabled)" },
          { status: 400 },
        );
      }
      if (userId === session.userId && status === "disabled") {
        return NextResponse.json(
          { error: "No puedes desactivar tu propia cuenta" },
          { status: 400 },
        );
      }
      if (status === "disabled") {
        const role = await db.query.roles.findFirst({
          where: eq(roles.id, membership.roleId),
        });
        if (role?.key === "owner") {
          const ownerCount = await db
            .select({ c: sql<number>`count(*)::int` })
            .from(memberships)
            .innerJoin(roles, eq(memberships.roleId, roles.id))
            .where(
              and(
                eq(memberships.tenantId, session.tenantId),
                eq(memberships.status, "active"),
                eq(roles.key, "owner"),
              ),
            );
          if ((ownerCount[0]?.c ?? 0) <= 1) {
            return NextResponse.json(
              { error: "No puedes desactivar al último propietario activo" },
              { status: 400 },
            );
          }
        }
      }
      await db
        .update(memberships)
        .set({ status, updatedAt: now })
        .where(eq(memberships.id, membership.id));
    }

    if (typeof body?.roleKey === "string") {
      const nextRole = body.roleKey.trim();
      if (!(await tenantHasRole(session.tenantId, nextRole))) {
        return NextResponse.json(
          { error: "roleKey inválido" },
          { status: 400 },
        );
      }
      if (nextRole === "owner" && session.roleKey !== "owner") {
        return NextResponse.json(
          { error: "Solo el propietario puede asignar rol owner" },
          { status: 403 },
        );
      }
      const currentRole = await db.query.roles.findFirst({
        where: eq(roles.id, membership.roleId),
      });
      if (
        currentRole?.key === "owner" &&
        nextRole !== "owner" &&
        userId === session.userId
      ) {
        const ownerCount = await db
          .select({ c: sql<number>`count(*)::int` })
          .from(memberships)
          .innerJoin(roles, eq(memberships.roleId, roles.id))
          .where(
            and(
              eq(memberships.tenantId, session.tenantId),
              eq(memberships.status, "active"),
              eq(roles.key, "owner"),
            ),
          );
        if ((ownerCount[0]?.c ?? 0) <= 1) {
          return NextResponse.json(
            { error: "No puedes quitar el último propietario activo" },
            { status: 400 },
          );
        }
      }
      await assignMembership({
        tenantId: session.tenantId,
        userId,
        roleKey: nextRole,
      });
    }

    return NextResponse.json({ ok: true, userId });
  } catch (err) {
    if (err instanceof AuthRequiredError) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }
    const message = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
