import type { SystemRoleKey } from "@/lib/db/schema/rbac";

/** Permission keys used by AI tools and API routes. */
export const PERMISSIONS = {
  POS_CONNECT: "pos.connect",
  POS_SYNC: "pos.sync",
  POS_WRITE: "pos.write",
  CHAT_USE: "chat.use",
  REPORTS_EXPORT: "reports.export",
  AUDIT_READ: "audit.read",
  MEMBERS_MANAGE: "members.manage",
  BILLING_MANAGE: "billing.manage",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const ALL = Object.values(PERMISSIONS);

/** Default system role → permission map (MVP seed). */
export const ROLE_PERMISSION_SEED: Record<SystemRoleKey, PermissionKey[]> = {
  owner: ALL,
  admin: [
    PERMISSIONS.POS_CONNECT,
    PERMISSIONS.POS_SYNC,
    PERMISSIONS.POS_WRITE,
    PERMISSIONS.CHAT_USE,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.AUDIT_READ,
    PERMISSIONS.MEMBERS_MANAGE,
  ],
  accountant: [
    PERMISSIONS.CHAT_USE,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.AUDIT_READ,
  ],
  manager: [
    PERMISSIONS.POS_SYNC,
    PERMISSIONS.CHAT_USE,
    PERMISSIONS.REPORTS_EXPORT,
  ],
  cashier: [PERMISSIONS.CHAT_USE],
  custom: [],
};

export function roleHasPermission(
  roleKey: SystemRoleKey,
  permission: PermissionKey,
): boolean {
  return ROLE_PERMISSION_SEED[roleKey]?.includes(permission) ?? false;
}
