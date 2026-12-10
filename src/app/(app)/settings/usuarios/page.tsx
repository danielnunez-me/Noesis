"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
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
};

type RoleInfo = {
  key: string;
  label: string;
  permissions: string[];
  editable?: boolean;
  isPreset?: boolean;
};

type PermInfo = { key: string; label: string };

function statusLabel(status: string) {
  return status === "disabled" ? "Desactivado" : "Activo";
}

function StatusPill({ status }: { status: string }) {
  const active = status !== "disabled";
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium",
        active
          ? "bg-emerald-500/15 text-emerald-800"
          : "bg-[var(--muted)] text-[var(--muted-foreground)]",
      )}
    >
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

  // Create user (collapsed by default)
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [roleKey, setRoleKey] = useState("cashier");
  const [createStatus, setCreateStatus] = useState<"active" | "disabled">(
    "active",
  );
  const [saving, setSaving] = useState(false);

  // Edit user
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState("cashier");
  const [editStatus, setEditStatus] = useState<"active" | "disabled">("active");
  const [editSaving, setEditSaving] = useState(false);

  // Roles tab — form above list; mode create | edit
  const [roleMode, setRoleMode] = useState<"edit" | "create">("edit");
  const [selectedRoleKey, setSelectedRoleKey] = useState("admin");
  const [roleTitle, setRoleTitle] = useState("");
  const [roleKeyInput, setRoleKeyInput] = useState("");
  const [rolePerms, setRolePerms] = useState<string[]>([]);
  const [roleSaving, setRoleSaving] = useState(false);

  const applyRoleToForm = useCallback((role: RoleInfo | undefined) => {
    if (!role) return;
    setSelectedRoleKey(role.key);
    setRoleTitle(role.label);
    setRoleKeyInput(role.key);
    setRolePerms(role.permissions);
    setRoleMode("edit");
  }, []);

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

  // Keep edit form in sync when the selected role or catalog changes (not while creating).
  useEffect(() => {
    if (roleMode !== "edit") return;
    const role = roles.find((r) => r.key === selectedRoleKey);
    if (!role) return;
    setRoleTitle(role.label);
    setRoleKeyInput(role.key);
    setRolePerms(role.permissions);
  }, [roles, selectedRoleKey, roleMode]);

  const roleOptions = useMemo(
    () => roles.map((r) => ({ value: r.key, label: r.label })),
    [roles],
  );

  const selectedRole = roles.find((r) => r.key === selectedRoleKey);
  const roleLocked =
    roleMode === "edit" && selectedRoleKey === "owner" && !canEditOwnerRole;

  function startCreateRole() {
    setRoleMode("create");
    setRoleTitle("");
    setRoleKeyInput("");
    setRolePerms([]);
    setMessage(null);
    setError(null);
  }

  function selectRole(key: string) {
    const role = roles.find((r) => r.key === key);
    applyRoleToForm(role);
    setMessage(null);
    setError(null);
  }

  function toggleRolePerm(key: string) {
    if (roleLocked) return;
    setRolePerms((prev) =>
      prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key],
    );
  }

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        email,
        password,
        roleKey,
        status: createStatus,
      }),
    });
    const data = (await res.json()) as { error?: string };
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "No se pudo crear");
      return;
    }
    setName("");
    setEmail("");
    setPassword("");
    setRoleKey("cashier");
    setCreateStatus("active");
    setCreateOpen(false);
    setMessage("Usuario creado.");
    await load();
  }

  function startEdit(u: UserRow) {
    setEditingId(u.id);
    setEditName(u.name);
    setEditEmail(u.email);
    setEditRole(u.roleKey ?? "cashier");
    setEditStatus(u.status === "disabled" ? "disabled" : "active");
    setError(null);
    setMessage(null);
  }

  async function onSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingId) return;
    setEditSaving(true);
    setError(null);
    const res = await fetch("/api/admin/users", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        userId: editingId,
        name: editName,
        email: editEmail,
        roleKey: editRole,
        status: editStatus,
      }),
    });
    const data = (await res.json()) as { error?: string };
    setEditSaving(false);
    if (!res.ok) {
      setError(data.error ?? "No se pudo guardar");
      return;
    }
    setEditingId(null);
    setMessage("Usuario actualizado.");
    await load();
  }

  async function onSaveRole(e: React.FormEvent) {
    e.preventDefault();
    if (roleLocked) return;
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
      if (data.role) applyRoleToForm(data.role);
      setMessage("Rol creado.");
      const usersRes = await fetch("/api/admin/users");
      if (usersRes.ok) {
        const usersData = (await usersRes.json()) as { users?: UserRow[] };
        setUsers(usersData.users ?? []);
      }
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
      if (updated) applyRoleToForm(updated);
    }
    setMessage("Rol actualizado.");
    const usersRes = await fetch("/api/admin/users");
    if (usersRes.ok) {
      const usersData = (await usersRes.json()) as { users?: UserRow[] };
      setUsers(usersData.users ?? []);
    }
  }

  return (
    <div className="w-full">
      <header className={SETTINGS_STICKY_HEADER}>
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Usuarios y roles
        </h1>
        <p className={SETTINGS_SUBTITLE}>
          Invita o crea cuentas del tenant. Define títulos y permisos por
          función. Sin registro público.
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
        <p className={`${SETTINGS_CONTENT_TOP} rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-4 py-3 text-sm`}>
          No tienes permiso para gestionar usuarios (
          <code>members.manage</code>).
        </p>
      ) : null}

      {message ? (
        <p className="mt-4 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
          {message}
        </p>
      ) : null}
      {error ? (
        <p className="mt-4 text-sm text-red-700">{error}</p>
      ) : null}

      {!forbidden && tab === "usuarios" ? (
        <>
          <div className={SETTINGS_CONTENT_TOP}>
            {!createOpen ? (
              <Button
                type="button"
                onClick={() => {
                  setCreateOpen(true);
                  setMessage(null);
                  setError(null);
                }}
              >
                Crear usuario
              </Button>
            ) : (
              <form
                onSubmit={onCreate}
                className="rounded-lg border border-[var(--border)] p-4 sm:p-5"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                    Crear / invitar usuario
                  </h2>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setCreateOpen(false)}
                  >
                    Ocultar
                  </Button>
                </div>
                <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                  Contraseña temporal · el usuario inicia sesión con email
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  <label className="block text-sm">
                    Nombre
                    <input
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                      placeholder="Ana Pérez"
                    />
                  </label>
                  <label className="block text-sm">
                    Email
                    <input
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                      placeholder="ana@negocio.com"
                    />
                  </label>
                  <label className="block text-sm">
                    Contraseña temporal
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                      placeholder="mín. 8 caracteres"
                    />
                  </label>
                  <label className="block text-sm">
                    Rol
                    <select
                      value={roleKey}
                      onChange={(e) => setRoleKey(e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                    >
                      {(roleOptions.length
                        ? roleOptions
                        : [{ value: "cashier", label: "Cajero" }]
                      ).map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="block text-sm">
                    Estado inicial
                    <select
                      value={createStatus}
                      onChange={(e) =>
                        setCreateStatus(
                          e.target.value === "disabled"
                            ? "disabled"
                            : "active",
                        )
                      }
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                    >
                      <option value="active">Activo</option>
                      <option value="disabled">Desactivado</option>
                    </select>
                  </label>
                </div>
                <p className="mt-3 text-xs text-[var(--muted-foreground)]">
                  Los permisos del rol se configuran en la pestaña{" "}
                  <button
                    type="button"
                    className="underline"
                    onClick={() => setTab("roles")}
                  >
                    Roles
                  </button>
                  .
                </p>
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button type="submit" disabled={saving || loading}>
                    {saving ? "Creando…" : "Crear usuario"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setCreateOpen(false)}
                  >
                    Cancelar
                  </Button>
                </div>
              </form>
            )}
          </div>

          <section className="mt-8">
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                Miembros
              </h2>
              <p className="text-xs text-[var(--muted-foreground)]">
                {users.length}{" "}
                {users.length === 1 ? "cuenta" : "cuentas"}
              </p>
            </div>
            {loading ? (
              <p className="mt-4 text-sm text-[var(--muted-foreground)]">
                Cargando…
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                {users.map((u) => (
                  <li key={u.id} className="px-4 py-4 text-sm sm:px-5">
                    {editingId === u.id ? (
                      <form
                        onSubmit={onSaveEdit}
                        className="grid gap-3 sm:grid-cols-2"
                      >
                        <label className="block text-sm">
                          Nombre
                          <input
                            required
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                          />
                        </label>
                        <label className="block text-sm">
                          Email
                          <input
                            type="email"
                            required
                            value={editEmail}
                            onChange={(e) => setEditEmail(e.target.value)}
                            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                          />
                        </label>
                        {u.id === currentUserId ? (
                          <p className="sm:col-span-2 text-xs text-[var(--muted-foreground)]">
                            Estás editando tu propia cuenta
                          </p>
                        ) : null}
                        <label className="block text-sm">
                          Rol
                          <select
                            value={editRole}
                            onChange={(e) => setEditRole(e.target.value)}
                            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                          >
                            {roleOptions.map((r) => (
                              <option key={r.value} value={r.value}>
                                {r.label}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label className="block text-sm">
                          Estado
                          <select
                            value={editStatus}
                            onChange={(e) =>
                              setEditStatus(
                                e.target.value === "disabled"
                                  ? "disabled"
                                  : "active",
                              )
                            }
                            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                          >
                            <option value="active">Activo</option>
                            <option value="disabled">Desactivado</option>
                          </select>
                        </label>
                        <div className="flex flex-wrap gap-2 sm:col-span-2">
                          <Button type="submit" disabled={editSaving}>
                            {editSaving ? "Guardando…" : "Guardar"}
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setEditingId(null)}
                          >
                            Cancelar
                          </Button>
                        </div>
                      </form>
                    ) : (
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="font-medium">{u.name}</p>
                            <StatusPill status={u.status} />
                            {u.id === currentUserId ? (
                              <span className="text-xs text-[var(--muted-foreground)]">
                                (tú)
                              </span>
                            ) : null}
                          </div>
                          <p className="truncate text-[var(--muted-foreground)]">
                            {u.email}
                          </p>
                          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                            {u.roleName ??
                              roles.find((r) => r.key === u.roleKey)?.label ??
                              u.roleKey ??
                              "—"}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => startEdit(u)}
                        >
                          Editar
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
                {!users.length ? (
                  <li className="px-4 py-6 text-sm text-[var(--muted-foreground)] sm:px-5">
                    Aún no hay miembros. Usa «Crear usuario» arriba.
                  </li>
                ) : null}
              </ul>
            )}
          </section>
        </>
      ) : null}

      {!forbidden && tab === "roles" ? (
        <div className={`${SETTINGS_CONTENT_TOP} space-y-6`}>
          <form
            onSubmit={onSaveRole}
            className="rounded-lg border border-[var(--border)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-[family-name:var(--font-display)] text-xl">
                {roleMode === "create"
                  ? "Nuevo rol"
                  : selectedRole?.label ?? "Editar rol"}
              </h2>
              <div className="flex flex-wrap gap-2">
                {roleMode === "edit" ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={startCreateRole}
                  >
                    Nuevo rol
                  </Button>
                ) : (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      applyRoleToForm(
                        roles.find((r) => r.key === selectedRoleKey) ??
                          roles[0],
                      )
                    }
                  >
                    Volver a editar
                  </Button>
                )}
              </div>
            </div>

            {loading && roleMode === "edit" && !selectedRole ? (
              <p className="mt-4 text-sm text-[var(--muted-foreground)]">
                Cargando roles…
              </p>
            ) : (
              <>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                  {roleMode === "create"
                    ? "Crea un rol adicional del negocio con título y permisos propios."
                    : selectedRole?.isPreset === false
                      ? "Rol personalizado del tenant."
                      : "Preset del sistema — puedes ajustar título y permisos."}
                </p>

                {roleLocked ? (
                  <p className="mt-4 rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-3 py-2 text-sm">
                    Solo el Propietario puede editar este rol.
                  </p>
                ) : null}

                <label className="mt-5 block text-sm">
                  Título del rol (ES)
                  <input
                    required
                    value={roleTitle}
                    disabled={roleLocked}
                    onChange={(e) => setRoleTitle(e.target.value)}
                    className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                    placeholder="Ej. Supervisor de turno"
                  />
                </label>

                {roleMode === "create" ? (
                  <label className="mt-3 block text-sm">
                    Clave interna (opcional)
                    <input
                      value={roleKeyInput}
                      onChange={(e) => setRoleKeyInput(e.target.value)}
                      className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 font-mono text-sm"
                      placeholder="se genera desde el título"
                    />
                  </label>
                ) : (
                  <p className="mt-2 text-xs text-[var(--muted-foreground)]">
                    Clave: <code>{selectedRoleKey}</code>
                  </p>
                )}

                <fieldset className="mt-5">
                  <legend className="text-sm font-medium">
                    Permisos por función
                  </legend>
                  <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                    {permissions.map((p) => (
                      <li key={p.key}>
                        <label className="flex items-start gap-2 text-sm">
                          <input
                            type="checkbox"
                            className="mt-1"
                            disabled={roleLocked}
                            checked={rolePerms.includes(p.key)}
                            onChange={() => toggleRolePerm(p.key)}
                          />
                          <span>
                            <span className="block">{p.label}</span>
                            <span className="text-xs text-[var(--muted-foreground)]">
                              {p.key}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </fieldset>

                <div className="mt-5 flex flex-wrap gap-2">
                  <Button type="submit" disabled={roleSaving || roleLocked}>
                    {roleSaving
                      ? "Guardando…"
                      : roleMode === "create"
                        ? "Crear rol"
                        : "Guardar rol"}
                  </Button>
                  {roleMode === "edit" ? (
                    <Button
                      type="button"
                      variant="outline"
                      disabled={roleLocked}
                      onClick={() => {
                        const role = roles.find(
                          (r) => r.key === selectedRoleKey,
                        );
                        setRoleTitle(role?.label ?? "");
                        setRolePerms(role?.permissions ?? []);
                      }}
                    >
                      Descartar
                    </Button>
                  ) : null}
                </div>
              </>
            )}
          </form>

          <section>
            <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Roles del negocio
            </h2>
            <ul className="mt-3 divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
              {roles.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    onClick={() => selectRole(r.key)}
                    className={cn(
                      "flex w-full items-start justify-between gap-3 px-4 py-3 text-left text-sm transition-colors sm:px-5",
                      roleMode === "edit" && selectedRoleKey === r.key
                        ? "bg-[var(--sidebar-active)]"
                        : "hover:bg-[var(--muted)]/50",
                    )}
                  >
                    <span>
                      <span className="font-medium">{r.label}</span>
                      <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">
                        {r.key}
                        {r.isPreset === false
                          ? " · personalizado"
                          : " · preset"}
                        {" · "}
                        {r.permissions.length} permisos
                      </span>
                    </span>
                    <span className="shrink-0 text-xs text-[var(--muted-foreground)]">
                      Editar
                    </span>
                  </button>
                </li>
              ))}
              {!roles.length ? (
                <li className="px-4 py-4 text-sm text-[var(--muted-foreground)]">
                  Sin roles
                </li>
              ) : null}
            </ul>
          </section>
        </div>
      ) : null}
    </div>
  );
}
