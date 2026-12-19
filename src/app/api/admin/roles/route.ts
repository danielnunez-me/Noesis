import { NextRequest, NextResponse } from "next/server";
import {
  canManageMembers,
  getAppSession,
} from "@/lib/auth/session";
import {
  createTenantRole,
  listTenantRoles,
  setRoleLabel,
  setRolePermissions,
  tenantHasRole,
} from "@/modules/rbac/bootstrap";
import {
  PERMISSIONS,
  PERMISSION_LABELS,
  type PermissionKey,
} from "@/modules/rbac/permissions";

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

    const roles = await listTenantRoles(session.tenantId);
    return NextResponse.json({
      roles,
      permissions: permissionCatalog(),
      tenantId: session.tenantId,
      currentRoleKey: session.roleKey,
      canEditOwnerRole: session.roleKey === "owner",
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

/** Create a new tenant-defined role. */
export async function POST(req: NextRequest) {
  try {
    const session = await getAppSession();
    if (!session) {
      return NextResponse.json({ error: "No autenticado" }, { status: 401 });
    }
    if (!canManageMembers(session)) {
      return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
    }

    const body = (await req.json().catch(() => null)) as {
      name?: string;
      key?: string;
      permissionKeys?: string[];
    } | null;

    const name = body?.name?.trim();
    if (!name) {
      return NextResponse.json(
        { error: "El título del rol es obligatorio" },
        { status: 400 },
      );
    }

    const created = await createTenantRole({
      tenantId: session.tenantId,
      name,
      key: body?.key,
      permissionKeys: Array.isArray(body?.permissionKeys)
        ? body.permissionKeys
        : [],
    });

    const roles = await listTenantRoles(session.tenantId);
    return NextResponse.json({ ok: true, role: created, roles });
  } catch (err) {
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
      roleKey?: string;
      name?: string;
      permissionKeys?: string[];
    } | null;

    const roleKey = body?.roleKey?.trim();
    if (!roleKey) {
      return NextResponse.json({ error: "roleKey inválido" }, { status: 400 });
    }

    const exists = await tenantHasRole(session.tenantId, roleKey);
    if (!exists) {
      return NextResponse.json({ error: "Rol no encontrado" }, { status: 404 });
    }

    if (roleKey === "owner" && session.roleKey !== "owner") {
      return NextResponse.json(
        { error: "Solo el propietario puede editar el rol Propietario" },
        { status: 403 },
      );
    }

    if (typeof body?.name === "string") {
      await setRoleLabel({
        tenantId: session.tenantId,
        roleKey,
        name: body.name,
      });
    }

    if (Array.isArray(body?.permissionKeys)) {
      let keys = body.permissionKeys;
      // Owner must keep ability to manage members (safety).
      if (roleKey === "owner" && !keys.includes(PERMISSIONS.MEMBERS_MANAGE)) {
        keys = [...keys, PERMISSIONS.MEMBERS_MANAGE];
      }
      await setRolePermissions({
        tenantId: session.tenantId,
        roleKey,
        permissionKeys: keys,
      });
    }

    const roles = await listTenantRoles(session.tenantId);
    return NextResponse.json({
      ok: true,
      roleKey,
      roles,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "error";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
