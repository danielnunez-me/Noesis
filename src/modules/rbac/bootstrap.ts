import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { hashPassword } from "better-auth/crypto";
import { getDb } from "@/lib/db/client";
import {
  account,
  businesses,
  memberships,
  permissions,
  profiles,
  rolePermissions,
  roles,
  tenants,
  user,
} from "@/lib/db/schema";
import {
  PERMISSIONS,
  ROLE_PERMISSION_SEED,
} from "@/modules/rbac/permissions";
import type { SystemRoleKey } from "@/lib/db/schema/rbac";

const SYSTEM_ROLE_NAMES: Record<SystemRoleKey, string> = {
  owner: "Propietario",
  admin: "Administrador",
  accountant: "Contador",
  manager: "Gerente",
  cashier: "Cajero",
  custom: "Personalizado",
};

/** Ensure permission + system role rows exist (idempotent). */
export async function ensureRbacSeed(tenantId: string | null = null) {
  const db = getDb();

  for (const key of Object.values(PERMISSIONS)) {
    const existing = await db.query.permissions.findFirst({
      where: eq(permissions.key, key),
    });
    if (!existing) {
      await db.insert(permissions).values({
        id: `perm_${key.replace(/\./g, "_")}`,
        key,
        description: key,
      });
    }
  }

  for (const [roleKey, permKeys] of Object.entries(ROLE_PERMISSION_SEED) as [
    SystemRoleKey,
    (typeof PERMISSIONS)[keyof typeof PERMISSIONS][],
  ][]) {
    const roleId = tenantId
      ? `role_${tenantId}_${roleKey}`
      : `role_system_${roleKey}`;
    const existingRole = await db.query.roles.findFirst({
      where: eq(roles.id, roleId),
    });
    if (!existingRole) {
      await db.insert(roles).values({
        id: roleId,
        tenantId: tenantId ?? undefined,
        key: roleKey,
        name: SYSTEM_ROLE_NAMES[roleKey],
      });
    }
    for (const pk of permKeys) {
      const perm = await db.query.permissions.findFirst({
        where: eq(permissions.key, pk),
      });
      if (!perm) continue;
      const rpId = `rp_${roleId}_${perm.id}`;
      const existingRp = await db.query.rolePermissions.findFirst({
        where: eq(rolePermissions.id, rpId),
      });
      if (!existingRp) {
        await db.insert(rolePermissions).values({
          id: rpId,
          roleId,
          permissionId: perm.id,
        });
      }
    }
  }
}

export async function ensureDefaultTenant(params: {
  name: string;
  slug: string;
}): Promise<{ tenantId: string; businessId: string }> {
  const db = getDb();
  const existing = await db.query.tenants.findFirst({
    where: eq(tenants.slug, params.slug),
  });
  if (existing) {
    const biz = await db.query.businesses.findFirst({
      where: eq(businesses.tenantId, existing.id),
    });
    return {
      tenantId: existing.id,
      businessId: biz?.id ?? existing.id,
    };
  }
  const tenantId = `tenant_${randomUUID().slice(0, 8)}`;
  const businessId = `biz_${randomUUID().slice(0, 8)}`;
  const now = new Date();
  await db.insert(tenants).values({
    id: tenantId,
    name: params.name,
    slug: params.slug,
    plan: "mvp",
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(businesses).values({
    id: businessId,
    tenantId,
    name: params.name,
    timezone: "America/Caracas",
    currency: "USD",
    createdAt: now,
    updatedAt: now,
  });
  await ensureRbacSeed(null);
  await ensureRbacSeed(tenantId);
  return { tenantId, businessId };
}

export async function createUserWithPassword(params: {
  email: string;
  name: string;
  password: string;
}): Promise<{ userId: string }> {
  const db = getDb();
  const email = params.email.trim().toLowerCase();
  const existing = await db.query.user.findFirst({
    where: eq(user.email, email),
  });
  if (existing) {
    throw new Error(`Ya existe un usuario con email ${email}`);
  }
  const userId = randomUUID();
  const now = new Date();
  const hashed = await hashPassword(params.password);
  await db.insert(user).values({
    id: userId,
    name: params.name.trim(),
    email,
    emailVerified: true,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(account).values({
    id: randomUUID(),
    accountId: userId,
    providerId: "credential",
    userId,
    password: hashed,
    createdAt: now,
    updatedAt: now,
  });
  await db.insert(profiles).values({
    id: userId,
    email,
    name: params.name.trim(),
    createdAt: now,
    updatedAt: now,
  });
  return { userId };
}

export async function assignMembership(params: {
  tenantId: string;
  userId: string;
  roleKey: SystemRoleKey;
}): Promise<{ membershipId: string }> {
  const db = getDb();
  await ensureRbacSeed(params.tenantId);
  const roleId = `role_${params.tenantId}_${params.roleKey}`;
  let role = await db.query.roles.findFirst({ where: eq(roles.id, roleId) });
  if (!role) {
    role = await db.query.roles.findFirst({
      where: eq(roles.id, `role_system_${params.roleKey}`),
    });
  }
  if (!role) {
    throw new Error(`Rol no encontrado: ${params.roleKey}`);
  }
  const membershipId = randomUUID();
  const now = new Date();
  const existing = await db.query.memberships.findFirst({
    where: eq(memberships.userId, params.userId),
  });
  if (existing && existing.tenantId === params.tenantId) {
    await db
      .update(memberships)
      .set({ roleId: role.id, updatedAt: now })
      .where(eq(memberships.id, existing.id));
    return { membershipId: existing.id };
  }
  await db.insert(memberships).values({
    id: membershipId,
    tenantId: params.tenantId,
    userId: params.userId,
    roleId: role.id,
    status: "active",
    createdAt: now,
    updatedAt: now,
  });
  return { membershipId };
}

/** Replace permission grants for a tenant role (function-level RBAC). */
export async function setRolePermissions(params: {
  tenantId: string;
  roleKey: SystemRoleKey;
  permissionKeys: string[];
}): Promise<void> {
  const db = getDb();
  await ensureRbacSeed(params.tenantId);
  const roleId = `role_${params.tenantId}_${params.roleKey}`;
  const role = await db.query.roles.findFirst({ where: eq(roles.id, roleId) });
  if (!role) {
    throw new Error(`Rol no encontrado: ${params.roleKey}`);
  }

  const allowed = new Set(Object.values(PERMISSIONS));
  const keys = params.permissionKeys.filter((k) => allowed.has(k as never));

  const existing = await db
    .select()
    .from(rolePermissions)
    .where(eq(rolePermissions.roleId, roleId));
  for (const row of existing) {
    await db.delete(rolePermissions).where(eq(rolePermissions.id, row.id));
  }

  for (const pk of keys) {
    const perm = await db.query.permissions.findFirst({
      where: eq(permissions.key, pk),
    });
    if (!perm) continue;
    const rpId = `rp_${roleId}_${perm.id}`;
    await db.insert(rolePermissions).values({
      id: rpId,
      roleId,
      permissionId: perm.id,
    });
  }
}

/** @deprecated Prefer setRolePermissions — kept for older call sites. */
export async function setCustomRolePermissions(params: {
  tenantId: string;
  permissionKeys: string[];
}): Promise<void> {
  return setRolePermissions({
    tenantId: params.tenantId,
    roleKey: "custom",
    permissionKeys: params.permissionKeys,
  });
}

export async function getRolePermissionKeys(
  tenantId: string,
  roleKey: SystemRoleKey,
): Promise<string[]> {
  const db = getDb();
  await ensureRbacSeed(tenantId);
  const roleId = `role_${tenantId}_${roleKey}`;
  const rows = await db
    .select({ key: permissions.key })
    .from(rolePermissions)
    .innerJoin(permissions, eq(rolePermissions.permissionId, permissions.id))
    .where(eq(rolePermissions.roleId, roleId));
  if (rows.length > 0) {
    return rows.map((r) => r.key);
  }
  // Fallback to seed if tenant role has no grants yet.
  return ROLE_PERMISSION_SEED[roleKey] ?? [];
}

export async function getCustomRolePermissionKeys(
  tenantId: string,
): Promise<string[]> {
  return getRolePermissionKeys(tenantId, "custom");
}

export async function getRoleLabel(
  tenantId: string,
  roleKey: SystemRoleKey,
): Promise<string> {
  const db = getDb();
  await ensureRbacSeed(tenantId);
  const role = await db.query.roles.findFirst({
    where: eq(roles.id, `role_${tenantId}_${roleKey}`),
  });
  return role?.name?.trim() || SYSTEM_ROLE_NAMES[roleKey];
}

export async function setRoleLabel(params: {
  tenantId: string;
  roleKey: SystemRoleKey;
  name: string;
}): Promise<void> {
  const db = getDb();
  await ensureRbacSeed(params.tenantId);
  const name = params.name.trim();
  if (!name) {
    throw new Error("El título del rol no puede estar vacío");
  }
  const roleId = `role_${params.tenantId}_${params.roleKey}`;
  const role = await db.query.roles.findFirst({ where: eq(roles.id, roleId) });
  if (!role) {
    throw new Error(`Rol no encontrado: ${params.roleKey}`);
  }
  await db.update(roles).set({ name }).where(eq(roles.id, roleId));
}

export async function listTenantRoles(tenantId: string): Promise<
  Array<{
    key: SystemRoleKey;
    label: string;
    permissions: string[];
    editable: boolean;
  }>
> {
  await ensureRbacSeed(tenantId);
  const out: Array<{
    key: SystemRoleKey;
    label: string;
    permissions: string[];
    editable: boolean;
  }> = [];
  for (const key of Object.keys(ROLE_PERMISSION_SEED) as SystemRoleKey[]) {
    const [label, permissions] = await Promise.all([
      getRoleLabel(tenantId, key),
      getRolePermissionKeys(tenantId, key),
    ]);
    out.push({
      key,
      label,
      permissions,
      editable: true,
    });
  }
  return out;
}

/** Effective permissions for a role in a tenant (DB overlay, seed fallback). */
export async function getEffectiveRolePermissions(
  tenantId: string,
  roleKey: SystemRoleKey,
): Promise<(typeof PERMISSIONS)[keyof typeof PERMISSIONS][]> {
  const allowed = new Set(Object.values(PERMISSIONS));
  const keys = await getRolePermissionKeys(tenantId, roleKey);
  return keys.filter(
    (k): k is (typeof PERMISSIONS)[keyof typeof PERMISSIONS] =>
      allowed.has(k as never),
  );
}

export async function countUsers(): Promise<number> {
  const db = getDb();
  const rows = await db.select({ id: user.id }).from(user).limit(2);
  return rows.length;
}

/**
 * First-owner bootstrap when the user table is empty.
 * Safe to call repeatedly — no-ops if any user already exists.
 */
export async function bootstrapOwnerIfEmpty(params: {
  email: string;
  name: string;
  password: string;
  tenantName?: string;
  tenantSlug?: string;
}): Promise<{ created: boolean; userId?: string; tenantId?: string }> {
  const n = await countUsers();
  if (n > 0) {
    return { created: false };
  }
  const { tenantId } = await ensureDefaultTenant({
    name: params.tenantName ?? "Negocio NOESIS",
    slug: params.tenantSlug ?? "principal",
  });
  const { userId } = await createUserWithPassword({
    email: params.email,
    name: params.name,
    password: params.password,
  });
  await assignMembership({
    tenantId,
    userId,
    roleKey: "owner",
  });
  return { created: true, userId, tenantId };
}
