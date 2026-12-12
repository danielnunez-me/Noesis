"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { MoreHorizontal, Plus, RefreshCw, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SETTINGS_CONTENT_TOP,
  SETTINGS_STICKY_HEADER,
  SETTINGS_SUBTITLE,
} from "@/components/settings/settings-chrome";
import { cn } from "@/lib/utils";

type TabId = "usuarios" | "roles";

type UserRow = {
  id: string;
  name: string;
  email: string;
  roleKey: string | null;
  roleName: string | null;
  status: string;
  createdAt: string;
  lastAccessAt?: string | null;
};

type RoleInfo = {
  key: string;
  label: string;
  permissions: string[];
  editable?: boolean;
  isPreset?: boolean;
};

type PermInfo = { key: string; label: string };

type DrawerMode = "create" | "edit" | null;

const PERMISSION_DOMAINS: { id: string; label: string; keys: string[] }[] = [
  {
    id: "pos",
    label: "POS",
    keys: ["pos.connect", "pos.sync", "pos.write"],
  },
  {
    id: "chat",
    label: "IA / Chat",
    keys: ["chat.use"],
  },
  {
    id: "reports",
    label: "Reportes",
    keys: ["reports.export"],
  },
  {
    id: "audit",
    label: "Auditoría",
    keys: ["audit.read"],
  },
  {
    id: "admin",
    label: "Administración",
    keys: [
      "members.manage",
      "settings.manage",
      "billing.manage",
      "data.manage",
    ],
  },
];

function initials(name: string) {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ""}${parts[1][0] ?? ""}`.toUpperCase();
}

function statusLabel(status: string) {
  return status === "disabled" ? "Inactivo" : "Activo";
}

function formatAccess(iso?: string | null) {
  if (!iso) return "Nunca";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Nunca";
  return d.toLocaleString("es-VE", {
    dateStyle: "short",
    timeStyle: "short",
  });
}

function generatePassword(length = 14) {
  const alphabet =
    "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

function permCountLabel(n: number) {
  return n === 1 ? "1 permiso" : `${n} permisos`;
}

function StatusPill({ status }: { status: string }) {
  const active = status !== "disabled";
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium",
        active
          ? "bg-emerald-500/15 text-emerald-800"
          : "bg-[var(--muted)] text-[var(--muted-foreground)]",
      )}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          active ? "bg-emerald-600" : "bg-[var(--muted-foreground)]",
        )}
      />
      {statusLabel(status)}
    </span>
  );
}

export default function UsuariosPage() {
  const [tab, setTab] = useState<TabId>("usuarios");
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [permissions, setPermissions] = useState<PermInfo[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [canEditOwnerRole, setCanEditOwnerRole] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);

  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);

  const [drawerMode, setDrawerMode] = useState<DrawerMode>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftName, setDraftName] = useState("");
  const [draftEmail, setDraftEmail] = useState("");
  const [draftPassword, setDraftPassword] = useState("");
  const [draftRole, setDraftRole] = useState("cashier");
  const [draftActive, setDraftActive] = useState(true);
  const [drawerSaving, setDrawerSaving] = useState(false);

  const [roleMode, setRoleMode] = useState<"edit" | "create">("edit");
  const [selectedRoleKey, setSelectedRoleKey] = useState("admin");
  const [roleTitle, setRoleTitle] = useState("");
  const [roleKeyInput, setRoleKeyInput] = useState("");
  const [rolePerms, setRolePerms] = useState<string[]>([]);
  const [savedRoleSnapshot, setSavedRoleSnapshot] = useState({
    title: "",
    perms: [] as string[],
  });
  const [roleSaving, setRoleSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const [usersRes, rolesRes] = await Promise.all([
      fetch("/api/admin/users"),
      fetch("/api/admin/roles"),
    ]);

    if (usersRes.status === 403 || rolesRes.status === 403) {
      setForbidden(true);
      setUsers([]);
      setLoading(false);
      return;
    }
    if (usersRes.status === 401) {
      setError("Debes iniciar sesión.");
      setLoading(false);
      return;
    }

    const usersData = (await usersRes.json()) as {
      users?: UserRow[];
      roles?: RoleInfo[];
      permissions?: PermInfo[];
      currentUserId?: string;
      error?: string;
    };
    const rolesData = (await rolesRes.json()) as {
      roles?: RoleInfo[];
      permissions?: PermInfo[];
      canEditOwnerRole?: boolean;
      error?: string;
    };

    if (!usersRes.ok) {
      setError(usersData.error ?? "Error al cargar usuarios");
      setLoading(false);
      return;
    }
    if (!rolesRes.ok) {
      setError(rolesData.error ?? "Error al cargar roles");
      setLoading(false);
      return;
    }

    setForbidden(false);
    setUsers(usersData.users ?? []);
    const roleList = rolesData.roles ?? usersData.roles ?? [];
    setRoles(roleList);
    setPermissions(rolesData.permissions ?? usersData.permissions ?? []);
    setCurrentUserId(usersData.currentUserId ?? null);
    setCanEditOwnerRole(Boolean(rolesData.canEditOwnerRole));
    setSelectedRoleKey((prev) => {
      const pick = roleList.find((r) => r.key === prev) ?? roleList[0];
      return pick?.key ?? prev;
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (!drawerMode) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") closeDrawer();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [drawerMode]);

  useEffect(() => {
    if (roleMode !== "edit") return;
    const role = roles.find((r) => r.key === selectedRoleKey);
    if (!role) return;
    setRoleTitle(role.label);
    setRoleKeyInput(role.key);
    setRolePerms(role.permissions);
    setSavedRoleSnapshot({ title: role.label, perms: [...role.permissions] });
  }, [roles, selectedRoleKey, roleMode]);

  const filteredUsers = useMemo(() => {
    const q = query.trim().toLowerCase();
    return users.filter((u) => {
      if (roleFilter !== "all" && u.roleKey !== roleFilter) return false;
      if (!q) return true;
      return (
        u.name.toLowerCase().includes(q) || u.email.toLowerCase().includes(q)
      );
    });
  }, [users, query, roleFilter]);

  const selectedRole = roles.find((r) => r.key === selectedRoleKey);
  const roleLocked =
    roleMode === "edit" && selectedRoleKey === "owner" && !canEditOwnerRole;

  const roleDirty = useMemo(() => {
    if (roleMode === "create") {
      return (
        roleTitle.trim().length > 0 ||
        rolePerms.length > 0 ||
        roleKeyInput.trim().length > 0
      );
    }
    const titleChanged = roleTitle.trim() !== savedRoleSnapshot.title.trim();
    const permsChanged =
      rolePerms.length !== savedRoleSnapshot.perms.length ||
      rolePerms.some((p) => !savedRoleSnapshot.perms.includes(p));
    return titleChanged || permsChanged;
  }, [roleMode, roleTitle, rolePerms, roleKeyInput, savedRoleSnapshot]);

  const permLabel = useCallback(
    (key: string) => permissions.find((p) => p.key === key)?.label ?? key,
    [permissions],
  );

  function openCreateDrawer() {
    setDrawerMode("create");
    setEditingId(null);
    setDraftName("");
    setDraftEmail("");
    setDraftPassword("");
    setDraftRole(roles.find((r) => r.key === "cashier")?.key ?? roles[0]?.key ?? "cashier");
    setDraftActive(true);
    setError(null);
    setMessage(null);
    setMenuOpenId(null);
  }

  function openEditDrawer(u: UserRow) {
    setDrawerMode("edit");
    setEditingId(u.id);
    setDraftName(u.name);
    setDraftEmail(u.email);
    setDraftPassword("");
    setDraftRole(u.roleKey ?? "cashier");
    setDraftActive(u.status !== "disabled");
    setError(null);
    setMessage(null);
    setMenuOpenId(null);
  }

  function closeDrawer() {
    setDrawerMode(null);
    setEditingId(null);
  }

  async function saveDrawer(e: React.FormEvent) {
    e.preventDefault();
    setDrawerSaving(true);
    setError(null);
    setMessage(null);

    if (drawerMode === "create") {
      const res = await fetch("/api/admin/users", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: draftName,
          email: draftEmail,
          password: draftPassword,
          roleKey: draftRole,
          status: draftActive ? "active" : "disabled",
        }),
      });
      const data = (await res.json()) as { error?: string };
      setDrawerSaving(false);
      if (!res.ok) {
        setError(data.error ?? "No se pudo crear");
        return;
      }
      closeDrawer();
      setMessage("Usuario creado.");
      await load();
      return;
    }

    if (!editingId) {
      setDrawerSaving(false);
      return;
    }
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: editingId,
        name: draftName,
        email: draftEmail,
        roleKey: draftRole,
        status: draftActive ? "active" : "disabled",
        password: draftPassword.trim() ? draftPassword : undefined,
      }),
    });
    const data = (await res.json()) as { error?: string };
    setDrawerSaving(false);
    if (!res.ok) {
      setError(data.error ?? "No se pudo guardar");
      return;
    }
    closeDrawer();
    setMessage("Usuario actualizado.");
    await load();
  }

  function startCreateRole() {
    setRoleMode("create");
    setRoleTitle("");
    setRoleKeyInput("");
    setRolePerms([]);
    setSavedRoleSnapshot({ title: "", perms: [] });
    setMessage(null);
    setError(null);
  }

  function selectRole(key: string) {
    setRoleMode("edit");
    setSelectedRoleKey(key);
    setMessage(null);
    setError(null);
  }

  function discardRoleEdits() {
    if (roleMode === "create") {
      const fallback = roles.find((r) => r.key === selectedRoleKey) ?? roles[0];
      if (fallback) selectRole(fallback.key);
      return;
    }
    setRoleTitle(savedRoleSnapshot.title);
    setRolePerms([...savedRoleSnapshot.perms]);
  }

  function toggleRolePerm(key: string) {
    if (roleLocked) return;
    setRolePerms((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  function setDomainAll(domainKeys: string[], enabled: boolean) {
    if (roleLocked) return;
    setRolePerms((prev) => {
      const without = prev.filter((k) => !domainKeys.includes(k));
      return enabled ? [...without, ...domainKeys] : without;
    });
  }

  async function onSaveRole(e?: React.FormEvent) {
    e?.preventDefault();
    if (roleLocked || !roleDirty) return;
    setRoleSaving(true);
    setError(null);
    setMessage(null);

    if (roleMode === "create") {
      const res = await fetch("/api/admin/roles", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: roleTitle,
          key: roleKeyInput.trim() || undefined,
          permissionKeys: rolePerms,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        roles?: RoleInfo[];
        role?: RoleInfo;
      };
      setRoleSaving(false);
      if (!res.ok) {
        setError(data.error ?? "No se pudo crear el rol");
        return;
      }
      if (data.roles) setRoles(data.roles);
      if (data.role) {
        setRoleMode("edit");
        setSelectedRoleKey(data.role.key);
        setRoleTitle(data.role.label);
        setRoleKeyInput(data.role.key);
        setRolePerms(data.role.permissions);
        setSavedRoleSnapshot({
          title: data.role.label,
          perms: [...data.role.permissions],
        });
      }
      setMessage("Rol creado.");
      return;
    }

    const res = await fetch("/api/admin/roles", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        roleKey: selectedRoleKey,
        name: roleTitle,
        permissionKeys: rolePerms,
      }),
    });
    const data = (await res.json()) as {
      error?: string;
      roles?: RoleInfo[];
    };
    setRoleSaving(false);
    if (!res.ok) {
      setError(data.error ?? "No se pudo guardar el rol");
      return;
    }
    if (data.roles) {
      setRoles(data.roles);
      const updated = data.roles.find((r) => r.key === selectedRoleKey);
      if (updated) {
        setRoleTitle(updated.label);
        setRolePerms(updated.permissions);
        setSavedRoleSnapshot({
          title: updated.label,
          perms: [...updated.permissions],
        });
      }
    }
    setMessage("Rol actualizado.");
    const usersRes = await fetch("/api/admin/users");
    if (usersRes.ok) {
      const usersData = (await usersRes.json()) as { users?: UserRow[] };
      setUsers(usersData.users ?? []);
    }
  }

  return (
    <div className="relative w-full">
      <header className={SETTINGS_STICKY_HEADER}>
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Usuarios y roles
        </h1>
        <p className={SETTINGS_SUBTITLE}>
          Agrega personas de tu negocio, asígnales un rol y decide qué pueden
          ver o hacer. Solo quien invites puede entrar; no hay registro abierto.
        </p>
        <nav
          className="mt-3 flex gap-1 overflow-x-auto pb-1"
          aria-label="Secciones de usuarios"
        >
          {(
            [
              { id: "usuarios", label: "Usuarios" },
              { id: "roles", label: "Roles" },
            ] as const
          ).map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                setTab(t.id);
                setMessage(null);
                setError(null);
                setMenuOpenId(null);
              }}
              className={cn(
                "shrink-0 rounded-md px-3 py-1.5 text-sm transition-colors",
                tab === t.id
                  ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
                  : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]",
              )}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      {forbidden ? (
        <p
          className={`${SETTINGS_CONTENT_TOP} rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-4 py-3 text-sm`}
        >
          No tienes permiso para gestionar usuarios (
          <code>members.manage</code>).
        </p>
      ) : null}

      {message ? (
        <p className="mt-4 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {message}
        </p>
      ) : null}
      {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}

      {!forbidden && tab === "usuarios" ? (
        <div className={SETTINGS_CONTENT_TOP}>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <label className="relative min-w-0 flex-1">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]"
                aria-hidden
              />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por nombre o email…"
                className="h-10 w-full rounded-md border border-[var(--border)] bg-transparent py-2 pl-9 pr-3 text-sm"
              />
            </label>
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              className="h-10 rounded-md border border-[var(--border)] bg-transparent px-3 text-sm sm:w-48"
              aria-label="Filtrar por rol"
            >
              <option value="all">Todos los roles</option>
              {roles.map((r) => (
                <option key={r.key} value={r.key}>
                  {r.label}
                </option>
              ))}
            </select>
            <Button type="button" onClick={openCreateDrawer} className="shrink-0">
              <Plus className="size-4" aria-hidden />
              Crear usuario
            </Button>
          </div>

          <div className="mt-4 overflow-x-auto rounded-lg border border-[var(--border)]">
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-[var(--border)] bg-[var(--muted)]/30 text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                <tr>
                  <th className="px-3 py-2.5 font-medium">Usuario</th>
                  <th className="px-3 py-2.5 font-medium">Rol</th>
                  <th className="px-3 py-2.5 font-medium">Estado</th>
                  <th className="px-3 py-2.5 font-medium">Último acceso</th>
                  <th className="px-3 py-2.5 font-medium">
                    <span className="sr-only">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {loading ? (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-8 text-center text-[var(--muted-foreground)]"
                    >
                      Cargando…
                    </td>
                  </tr>
                ) : filteredUsers.length ? (
                  filteredUsers.map((u) => (
                    <tr key={u.id} className="hover:bg-[var(--muted)]/20">
                      <td className="px-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-[var(--muted)] text-xs font-semibold text-[var(--foreground)]">
                            {initials(u.name)}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate font-medium">
                              {u.name}
                              {u.id === currentUserId ? (
                                <span className="ml-1.5 text-xs font-normal text-[var(--muted-foreground)]">
                                  (tú)
                                </span>
                              ) : null}
                            </p>
                            <p className="truncate text-xs text-[var(--muted-foreground)]">
                              {u.email}
                            </p>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[var(--muted-foreground)]">
                        {u.roleName ??
                          roles.find((r) => r.key === u.roleKey)?.label ??
                          u.roleKey ??
                          "—"}
                      </td>
                      <td className="px-3 py-2.5">
                        <StatusPill status={u.status} />
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap text-[var(--muted-foreground)]">
                        {formatAccess(u.lastAccessAt)}
                      </td>
                      <td className="relative px-3 py-2.5 text-right">
                        <button
                          type="button"
                          className="inline-flex size-8 items-center justify-center rounded-md hover:bg-[var(--muted)]"
                          aria-label={`Acciones de ${u.name}`}
                          onClick={() =>
                            setMenuOpenId((id) => (id === u.id ? null : u.id))
                          }
                        >
                          <MoreHorizontal className="size-4" aria-hidden />
                        </button>
                        {menuOpenId === u.id ? (
                          <div className="absolute right-3 top-10 z-20 min-w-[9rem] rounded-md border border-[var(--border)] bg-[var(--background)] py-1 shadow-md">
                            <button
                              type="button"
                              className="block w-full px-3 py-1.5 text-left text-sm hover:bg-[var(--muted)]"
                              onClick={() => openEditDrawer(u)}
                            >
                              Editar
                            </button>
                          </div>
                        ) : null}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-3 py-8 text-center text-[var(--muted-foreground)]"
                    >
                      Sin resultados. Ajusta la búsqueda o crea un usuario.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}

      {!forbidden && tab === "roles" ? (
        <div
          className={`${SETTINGS_CONTENT_TOP} grid gap-4 lg:grid-cols-[16rem_minmax(0,1fr)]`}
        >
          <aside className="rounded-lg border border-[var(--border)]">
            <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2.5">
              <h2 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                Roles del negocio
              </h2>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={startCreateRole}
              >
                <Plus className="size-3.5" aria-hidden />
                Nuevo rol
              </Button>
            </div>
            <ul className="max-h-[28rem] overflow-y-auto p-1.5">
              {roles.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    onClick={() => selectRole(r.key)}
                    className={cn(
                      "flex w-full items-start justify-between gap-2 rounded-md px-2.5 py-2 text-left text-sm transition-colors",
                      roleMode === "edit" && selectedRoleKey === r.key
                        ? "bg-[var(--sidebar-active)]"
                        : "hover:bg-[var(--muted)]/60",
                    )}
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium">
                        {r.label}
                      </span>
                      <span className="text-xs text-[var(--muted-foreground)]">
                        {permCountLabel(r.permissions.length)}
                        {r.isPreset === false ? " · extra" : ""}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <section className="flex min-h-[28rem] flex-col rounded-lg border border-[var(--border)]">
            <div className="border-b border-[var(--border)] px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <label className="block text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                    Título (ES)
                  </label>
                  <input
                    value={roleTitle}
                    disabled={roleLocked}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 text-base font-medium"
                    placeholder="Ej. Supervisor de turno"
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 pt-5">
                  {roleMode === "create" ? (
                    <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]">
                      nuevo
                    </span>
                  ) : selectedRole?.isPreset === false ? (
                    <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]">
                      personalizado
                    </span>
                  ) : (
                    <span className="rounded-full bg-[var(--muted)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]">
                      preset
                    </span>
                  )}
                  <span className="rounded-full border border-[var(--border)] px-2 py-0.5 font-mono text-xs text-[var(--muted-foreground)]">
                    {roleMode === "create"
                      ? roleKeyInput.trim() || "auto"
                      : selectedRoleKey}
                  </span>
                </div>
              </div>
              {roleMode === "create" ? (
                <label className="mt-3 block text-xs text-[var(--muted-foreground)]">
                  Clave interna (opcional)
                  <input
                    value={roleKeyInput}
                    onChange={(e) => setRoleKeyInput(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-1.5 font-mono text-sm text-[var(--foreground)]"
                    placeholder="se genera desde el título"
                  />
                </label>
              ) : null}
              {roleLocked ? (
                <p className="mt-2 text-xs text-[var(--muted-foreground)]">
                  Solo el Propietario puede editar este rol.
                </p>
              ) : null}
            </div>

            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-4">
              {PERMISSION_DOMAINS.map((domain) => {
                const domainKeys = domain.keys.filter((k) =>
                  permissions.some((p) => p.key === k),
                );
                if (!domainKeys.length) return null;
                const allOn = domainKeys.every((k) => rolePerms.includes(k));
                const someOn =
                  !allOn && domainKeys.some((k) => rolePerms.includes(k));
                return (
                  <div
                    key={domain.id}
                    className="rounded-md border border-[var(--border)]"
                  >
                    <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3 py-2">
                      <h3 className="text-sm font-medium">{domain.label}</h3>
                      <label className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
                        Todos
                        <input
                          type="checkbox"
                          disabled={roleLocked}
                          checked={allOn}
                          ref={(el) => {
                            if (el) el.indeterminate = someOn;
                          }}
                          onChange={(e) =>
                            setDomainAll(domainKeys, e.target.checked)
                          }
                        />
                      </label>
                    </div>
                    <ul className="divide-y divide-[var(--border)]">
                      {domainKeys.map((key) => (
                        <li key={key}>
                          <label className="flex cursor-pointer items-center justify-between gap-3 px-3 py-2 text-sm">
                            <span>
                              <span className="block">{permLabel(key)}</span>
                              <span className="font-mono text-[11px] text-[var(--muted-foreground)]">
                                {key}
                              </span>
                            </span>
                            <input
                              type="checkbox"
                              disabled={roleLocked}
                              checked={rolePerms.includes(key)}
                              onChange={() => toggleRolePerm(key)}
                            />
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>

            <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] bg-[var(--background)]/95 px-4 py-3 backdrop-blur">
              <p className="text-xs text-[var(--muted-foreground)]">
                {roleDirty
                  ? "Cambios sin guardar"
                  : "Sin cambios pendientes"}
              </p>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  disabled={roleLocked || !roleDirty || roleSaving}
                  onClick={discardRoleEdits}
                >
                  Descartar
                </Button>
                <Button
                  type="button"
                  disabled={roleLocked || !roleDirty || roleSaving}
                  onClick={() => void onSaveRole()}
                >
                  {roleSaving
                    ? "Guardando…"
                    : roleMode === "create"
                      ? "Crear rol"
                      : "Guardar rol"}
                </Button>
              </div>
            </div>
          </section>
        </div>
      ) : null}

      {drawerMode ? (
        <div className="fixed inset-0 z-50 flex justify-end">
          <button
            type="button"
            className="absolute inset-0 bg-[color-mix(in_srgb,var(--foreground)_35%,transparent)]"
            aria-label="Cerrar panel"
            onClick={closeDrawer}
          />
          <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--background)] shadow-xl">
            <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
              <h2 className="font-[family-name:var(--font-display)] text-lg">
                {drawerMode === "create" ? "Crear usuario" : "Editar usuario"}
              </h2>
              <button
                type="button"
                className="inline-flex size-8 items-center justify-center rounded-md hover:bg-[var(--muted)]"
                onClick={closeDrawer}
                aria-label="Cerrar"
              >
                <X className="size-4" aria-hidden />
              </button>
            </div>

            <form
              onSubmit={saveDrawer}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-4">
                <section>
                  <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                    Identidad
                  </h3>
                  <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    <label className="block text-sm sm:col-span-1">
                      Nombre
                      <input
                        required
                        value={draftName}
                        onChange={(e) => setDraftName(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                      />
                    </label>
                    <label className="block text-sm sm:col-span-1">
                      Email
                      <input
                        type="email"
                        required
                        value={draftEmail}
                        onChange={(e) => setDraftEmail(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                      />
                    </label>
                  </div>
                </section>

                <section>
                  <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                    Rol
                  </h3>
                  <ul className="mt-2 grid gap-2">
                    {roles.map((r) => (
                      <li key={r.key}>
                        <label
                          className={cn(
                            "flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 transition-colors",
                            draftRole === r.key
                              ? "border-[var(--foreground)] bg-[var(--muted)]/40"
                              : "border-[var(--border)] hover:bg-[var(--muted)]/20",
                          )}
                        >
                          <input
                            type="radio"
                            name="user-role"
                            className="mt-1"
                            checked={draftRole === r.key}
                            onChange={() => setDraftRole(r.key)}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-2">
                              <span className="font-medium">{r.label}</span>
                              <span className="text-xs text-[var(--muted-foreground)]">
                                {permCountLabel(r.permissions.length)}
                              </span>
                            </span>
                            <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">
                              {r.key}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </section>

                <section>
                  <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                    Contraseña
                    {drawerMode === "edit" ? " (opcional)" : ""}
                  </h3>
                  <div className="mt-2 flex gap-2">
                    <input
                      type="text"
                      required={drawerMode === "create"}
                      minLength={drawerMode === "create" ? 8 : undefined}
                      value={draftPassword}
                      onChange={(e) => setDraftPassword(e.target.value)}
                      placeholder={
                        drawerMode === "edit"
                          ? "Dejar vacío para no cambiar"
                          : "mín. 8 caracteres"
                      }
                      className="min-w-0 flex-1 rounded-md border border-[var(--border)] bg-transparent px-3 py-2 font-mono text-sm"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setDraftPassword(generatePassword())}
                      aria-label="Generar contraseña"
                    >
                      <RefreshCw className="size-4" aria-hidden />
                    </Button>
                  </div>
                </section>

                <section className="flex items-center justify-between gap-3 rounded-md border border-[var(--border)] px-3 py-3">
                  <div>
                    <p className="text-sm font-medium">Cuenta activa</p>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Desactivar bloquea el acceso al tenant
                    </p>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={draftActive}
                    onClick={() => setDraftActive((v) => !v)}
                    className={cn(
                      "relative h-6 w-11 rounded-full transition-colors",
                      draftActive
                        ? "bg-emerald-600"
                        : "bg-[var(--muted-foreground)]/40",
                    )}
                  >
                    <span
                      className={cn(
                        "absolute top-0.5 size-5 rounded-full bg-white transition-transform",
                        draftActive ? "left-5" : "left-0.5",
                      )}
                    />
                  </button>
                </section>
              </div>

              <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 py-3">
                <Button type="submit" disabled={drawerSaving}>
                  {drawerSaving
                    ? "Guardando…"
                    : drawerMode === "create"
                      ? "Crear usuario"
                      : "Guardar cambios"}
                </Button>
                <Button type="button" variant="outline" onClick={closeDrawer}>
                  Cancelar
                </Button>
              </div>
            </form>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
