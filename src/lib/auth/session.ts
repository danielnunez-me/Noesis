import { headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { getAuth } from "@/lib/auth/server";
import { getDb } from "@/lib/db/client";
import { memberships, roles, tenants } from "@/lib/db/schema";
import {
  PERMISSIONS,
  permissionsForRole,
  type PermissionKey,
} from "@/modules/rbac/permissions";
import type { SystemRoleKey } from "@/lib/db/schema/rbac";
import { LOCAL_TENANT_ID } from "@/modules/sync/ensure-local-connection";
import { isLoyversePatConfigured } from "@/lib/env";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import { getCustomRolePermissionKeys } from "@/modules/rbac/bootstrap";

export type AppSession = {
  userId: string;
  email: string;
  name: string;
  tenantId: string;
  roleKey: SystemRoleKey;
  membershipId: string | null;
  /** Effective function permissions (seed roles or tenant custom grants). */
  permissions: PermissionKey[];
};

export async function getAppSession(): Promise<AppSession | null> {
  try {
    const auth = getAuth();
    const session = await auth.api.getSession({
      headers: await headers(),
    });
    if (!session?.user?.id) return null;

    const db = getDb();
    const membership = await db.query.memberships.findFirst({
      where: eq(memberships.userId, session.user.id),
    });

    let tenantId = membership?.tenantId;
    let roleKey: SystemRoleKey = "cashier";
    const membershipId: string | null = membership?.id ?? null;

    if (membership) {
      if (membership.status === "disabled") {
        return null;
      }
      const role = await db.query.roles.findFirst({
        where: eq(roles.id, membership.roleId),
      });
      if (role?.key && isSystemRole(role.key)) {
        roleKey = role.key;
      }
    } else if (isLoyversePatConfigured()) {
      // Local PAT demo: allow session without membership against local tenant.
      tenantId = LOCAL_TENANT_ID;
      roleKey = "owner";
      const localTenant = await db.query.tenants.findFirst({
        where: eq(tenants.id, LOCAL_TENANT_ID),
      });
      if (!localTenant) {
        tenantId = undefined;
      }
    }

    if (!tenantId) return null;

    // PAT demo: mirrors live under LOCAL_TENANT_ID — prefer that for all data reads.
    const dataTenantId = resolveDataTenantId(tenantId);
    if (dataTenantId !== tenantId) {
      const localTenant = await db.query.tenants.findFirst({
        where: eq(tenants.id, dataTenantId),
      });
      if (localTenant) {
        tenantId = dataTenantId;
      }
    }

    let permissions: PermissionKey[] = permissionsForRole(roleKey);
    if (roleKey === "custom") {
      const keys = await getCustomRolePermissionKeys(tenantId);
      const allowed = new Set(Object.values(PERMISSIONS));
      permissions = keys.filter((k): k is PermissionKey => allowed.has(k as PermissionKey));
    }

    return {
      userId: session.user.id,
      email: session.user.email,
      name: session.user.name,
      tenantId,
      roleKey,
      membershipId,
      permissions,
    };
  } catch {
    return null;
  }
}

export async function requireAppSession(): Promise<AppSession> {
  const s = await getAppSession();
  if (!s) {
    throw new AuthRequiredError();
  }
  return s;
}

export function sessionHasPermission(
  session: AppSession,
  permission: PermissionKey,
): boolean {
  return session.permissions.includes(permission);
}

export function canManageMembers(session: AppSession): boolean {
  return sessionHasPermission(session, PERMISSIONS.MEMBERS_MANAGE);
}

export class AuthRequiredError extends Error {
  constructor() {
    super("Authentication required");
    this.name = "AuthRequiredError";
  }
}

function isSystemRole(key: string): key is SystemRoleKey {
  return (
    key === "owner" ||
    key === "admin" ||
    key === "accountant" ||
    key === "manager" ||
    key === "cashier" ||
    key === "custom"
  );
}

export async function getMembershipRoleKey(
  userId: string,
  tenantId: string,
): Promise<SystemRoleKey | null> {
  const db = getDb();
  const membership = await db.query.memberships.findFirst({
    where: and(
      eq(memberships.userId, userId),
      eq(memberships.tenantId, tenantId),
    ),
  });
  if (!membership) return null;
  const role = await db.query.roles.findFirst({
    where: eq(roles.id, membership.roleId),
  });
  if (!role?.key || !isSystemRole(role.key)) return null;
  return role.key;
}
