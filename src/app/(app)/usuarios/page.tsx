"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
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

  // Create user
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
  const [editRole, setEditRole] = useState("cashier");
  const [editStatus, setEditStatus] = useState<"active" | "disabled">("active");
  const [editSaving, setEditSaving] = useState(false);

  // Roles tab
  const [selectedRoleKey, setSelectedRoleKey] = useState("admin");
  const [roleTitle, setRoleTitle] = useState("");
  const [rolePerms, setRolePerms] = useState<string[]>([]);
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
      if (pick) {
        setRoleTitle(pick.label);
        setRolePerms(pick.permissions);
        return pick.key;
      }
      return prev;
    });
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const roleOptions = useMemo(
    () =>
      roles.map((r) => ({
        value: r.key,
        label: r.label,
      })),
    [roles],
  );

  const selectedRole = roles.find((r) => r.key === selectedRoleKey);
  const roleLocked =
    selectedRoleKey === "owner" && !canEditOwnerRole;

  function selectRole(key: string) {
    const role = roles.find((r) => r.key === key);
    setSelectedRoleKey(key);
    setRoleTitle(role?.label ?? "");
    setRolePerms(role?.permissions ?? []);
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
    setMessage("Usuario creado.");
    await load();
  }

  function startEdit(u: UserRow) {
    setEditingId(u.id);
    setEditName(u.name);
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
      }
    }
    setMessage(
      selectedRoleKey === "custom"
        ? "Rol personalizado guardado. Se aplica a todos los usuarios con ese rol."
        : "Permisos y título del rol guardados.",
    );
    // Refresh users so role names update in the list
    const usersRes = await fetch("/api/admin/users");
    if (usersRes.ok) {
      const usersData = (await usersRes.json()) as { users?: UserRow[] };
      setUsers(usersData.users ?? []);
    }
  }

  return (
    <div className="mx-auto w-full max-w-4xl px-4 py-8 sm:px-6">
      <header className="sticky top-0 z-10 -mx-4 border-b border-[var(--border)] bg-[var(--background)]/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Usuarios y roles
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Invita o crea cuentas del tenant. Define títulos y permisos por
          función. Sin registro público.
        </p>
        <nav
          className="mt-4 flex gap-1 overflow-x-auto pb-1"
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
        <p className="mt-8 rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-4 py-3 text-sm">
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
          <form
            onSubmit={onCreate}
            className="mt-8 rounded-lg border border-[var(--border)] p-4 sm:p-5"
          >
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                Crear / invitar usuario
              </h2>
              <p className="text-xs text-[var(--muted-foreground)]">
                Contraseña temporal · el usuario inicia sesión con email
              </p>
            </div>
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
                      e.target.value === "disabled" ? "disabled" : "active",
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
            <div className="mt-4">
              <Button type="submit" disabled={saving || loading}>
                {saving ? "Creando…" : "Crear usuario"}
              </Button>
            </div>
          </form>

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
                        <label className="block text-sm sm:col-span-2">
                          Nombre
                          <input
                            required
                            value={editName}
                            onChange={(e) => setEditName(e.target.value)}
                            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                          />
                        </label>
                        <p className="sm:col-span-2 text-[var(--muted-foreground)]">
                          {u.email}
                          {u.id === currentUserId ? " · tú" : ""}
                        </p>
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
                    Aún no hay miembros. Crea el primero arriba.
                  </li>
                ) : null}
              </ul>
            )}
          </section>
        </>
      ) : null}

      {!forbidden && tab === "roles" ? (
        <div className="mt-8 grid gap-6 lg:grid-cols-[14rem_minmax(0,1fr)]">
          <aside>
            <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Roles del negocio
            </h2>
            <ul className="mt-3 space-y-1">
              {roles.map((r) => (
                <li key={r.key}>
                  <button
                    type="button"
                    onClick={() => selectRole(r.key)}
                    className={cn(
                      "w-full rounded-md px-3 py-2 text-left text-sm transition-colors",
                      selectedRoleKey === r.key
                        ? "bg-[var(--sidebar-active)] text-[var(--foreground)]"
                        : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]",
                    )}
                  >
                    <span className="font-medium">{r.label}</span>
                    <span className="mt-0.5 block text-xs opacity-70">
                      {r.key}
                      {r.key === "custom" ? " · editable" : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <form
            onSubmit={onSaveRole}
            className="rounded-lg border border-[var(--border)] p-4 sm:p-5"
          >
            {loading || !selectedRole ? (
              <p className="text-sm text-[var(--muted-foreground)]">
                Cargando roles…
              </p>
            ) : (
              <>
                <h2 className="font-[family-name:var(--font-display)] text-xl">
                  {selectedRole.label}
                </h2>
                <p className="mt-1 text-sm text-[var(--muted-foreground)]">
                  Clave interna: <code>{selectedRole.key}</code>
                  {selectedRoleKey === "custom"
                    ? " — permisos y título totalmente editables."
                    : " — puedes ajustar título y permisos por defecto del tenant."}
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
                  />
                </label>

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
                    {roleSaving ? "Guardando…" : "Guardar rol"}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={roleLocked}
                    onClick={() => {
                      const role = roles.find((r) => r.key === selectedRoleKey);
                      setRoleTitle(role?.label ?? "");
                      setRolePerms(role?.permissions ?? []);
                    }}
                  >
                    Descartar
                  </Button>
                </div>
              </>
            )}
          </form>
        </div>
      ) : null}
    </div>
  );
}
