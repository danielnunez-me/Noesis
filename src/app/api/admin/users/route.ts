import { NextRequest, NextResponse } from "next/server";
import { and, eq, sql } from "drizzle-orm";
import {
  AuthRequiredError,
  canManageMembers,
  getAppSession,
} from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import { memberships, profiles, roles, user } from "@/lib/db/schema";
import type { SystemRoleKey } from "@/lib/db/schema/rbac";
import { SYSTEM_ROLE_KEYS } from "@/lib/db/schema/rbac";
import {
  assignMembership,
  createUserWithPassword,
  getCustomRolePermissionKeys,
  setCustomRolePermissions,
} from "@/modules/rbac/bootstrap";
import {
  PERMISSIONS,
  PERMISSION_LABELS,
  ROLE_LABELS,
  ROLE_PERMISSION_SEED,
  isSystemRoleKey,
  permissionsForRole,
  type PermissionKey,
} from "@/modules/rbac/permissions";

const MEMBERSHIP_STATUSES = ["active", "disabled"] as const;
type MembershipStatus = (typeof MEMBERSHIP_STATUSES)[number];

function roleCatalog(customPermissions: string[]) {
  return SYSTEM_ROLE_KEYS.map((key) => ({
    key,
    label: ROLE_LABELS[key],
    permissions:
      key === "custom"
        ? customPermissions
        : permissionsForRole(key),
  }));
}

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
      })
      .from(memberships)
      .innerJoin(user, eq(memberships.userId, user.id))
      .leftJoin(roles, eq(memberships.roleId, roles.id))
      .where(eq(memberships.tenantId, session.tenantId));

    const customPermissions = await getCustomRolePermissionKeys(
      session.tenantId,
    );

    return NextResponse.json({
      users: rows,
      tenantId: session.tenantId,
      currentUserId: session.userId,
      roles: roleCatalog(customPermissions),
      permissions: permissionCatalog(),
      customPermissions,
      rolePermissionSeed: ROLE_PERMISSION_SEED,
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
      permissionKeys?: string[];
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
    if (!isSystemRoleKey(roleKey)) {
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

    if (roleKey === "custom" && Array.isArray(body?.permissionKeys)) {
      await setCustomRolePermissions({
        tenantId: session.tenantId,
        permissionKeys: body.permissionKeys,
      });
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
      status: "active",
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
      roleKey?: string;
      status?: string;
      permissionKeys?: string[];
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
      if (!isSystemRoleKey(body.roleKey)) {
        return NextResponse.json(
          { error: "roleKey inválido" },
          { status: 400 },
        );
      }
      if (body.roleKey === "owner" && session.roleKey !== "owner") {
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
        body.roleKey !== "owner" &&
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
        roleKey: body.roleKey,
      });
    }

    if (Array.isArray(body?.permissionKeys)) {
      const effectiveRole =
        typeof body.roleKey === "string" && isSystemRoleKey(body.roleKey)
          ? body.roleKey
          : (
              await db.query.roles.findFirst({
                where: eq(roles.id, membership.roleId),
              })
            )?.key;
      if (effectiveRole === "custom") {
        await setCustomRolePermissions({
          tenantId: session.tenantId,
          permissionKeys: body.permissionKeys,
        });
      }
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
