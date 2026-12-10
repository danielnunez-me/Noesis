import { NextResponse } from "next/server";
import {
  getAppSession,
  sessionHasPermission,
} from "@/lib/auth/session";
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
