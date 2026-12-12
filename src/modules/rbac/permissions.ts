import type { SystemRoleKey } from "@/lib/db/schema/rbac";
import { SYSTEM_ROLE_KEYS } from "@/lib/db/schema/rbac";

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
  SETTINGS_MANAGE: "settings.manage",
  DATA_MANAGE: "data.manage",
} as const;

export type PermissionKey = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const ALL = Object.values(PERMISSIONS);

/** Spanish labels for permission keys (UI). */
export const PERMISSION_LABELS: Record<PermissionKey, string> = {
  [PERMISSIONS.POS_CONNECT]: "Conectar POS",
  [PERMISSIONS.POS_SYNC]: "Sincronizar POS",
  [PERMISSIONS.POS_WRITE]: "Escribir en POS",
  [PERMISSIONS.CHAT_USE]: "Usar chat IA",
  [PERMISSIONS.REPORTS_EXPORT]: "Exportar reportes",
  [PERMISSIONS.AUDIT_READ]: "Ver auditoría",
  [PERMISSIONS.MEMBERS_MANAGE]: "Gestionar usuarios",
  [PERMISSIONS.BILLING_MANAGE]: "Gestionar facturación",
  [PERMISSIONS.SETTINGS_MANAGE]: "Gestionar ajustes",
  [PERMISSIONS.DATA_MANAGE]: "Gestionar datos",
};

export const ROLE_LABELS: Record<SystemRoleKey, string> = {
  owner: "Propietario",
  admin: "Administrador",
  accountant: "Contador",
  manager: "Gerente",
  cashier: "Cajero",
  custom: "Personalizado",
};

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
    PERMISSIONS.SETTINGS_MANAGE,
    PERMISSIONS.DATA_MANAGE,
  ],
  accountant: [
    PERMISSIONS.CHAT_USE,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.AUDIT_READ,
    PERMISSIONS.DATA_MANAGE,
  ],
  manager: [
    PERMISSIONS.POS_SYNC,
    PERMISSIONS.CHAT_USE,
    PERMISSIONS.REPORTS_EXPORT,
    PERMISSIONS.DATA_MANAGE,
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

export function isSystemRoleKey(key: string): key is SystemRoleKey {
  return (SYSTEM_ROLE_KEYS as readonly string[]).includes(key);
}

export function permissionsForRole(roleKey: SystemRoleKey): PermissionKey[] {
  return ROLE_PERMISSION_SEED[roleKey] ?? [];
}
