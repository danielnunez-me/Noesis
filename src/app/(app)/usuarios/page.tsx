"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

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
};

type PermInfo = { key: string; label: string };

const ROLE_OPTIONS = [
  { value: "owner", label: "Propietario" },
  { value: "admin", label: "Administrador" },
  { value: "accountant", label: "Contador" },
  { value: "manager", label: "Gerente" },
  { value: "cashier", label: "Cajero" },
  { value: "custom", label: "Personalizado" },
] as const;

function statusLabel(status: string) {
  return status === "disabled" ? "Desactivado" : "Activo";
}

export default function UsuariosPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleInfo[]>([]);
  const [permissions, setPermissions] = useState<PermInfo[]>([]);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [roleKey, setRoleKey] = useState<string>("cashier");
  const [createPerms, setCreatePerms] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editRole, setEditRole] = useState("cashier");
  const [editStatus, setEditStatus] = useState<"active" | "disabled">("active");
  const [editPerms, setEditPerms] = useState<string[]>([]);
  const [editSaving, setEditSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetch("/api/admin/users");
    if (res.status === 403) {
      setForbidden(true);
      setUsers([]);
      setLoading(false);
      return;
    }
    if (res.status === 401) {
      setError("Debes iniciar sesión.");
      setLoading(false);
      return;
    }
    const data = (await res.json()) as {
      users?: UserRow[];
      roles?: RoleInfo[];
      permissions?: PermInfo[];
      customPermissions?: string[];
      currentUserId?: string;
      error?: string;
    };
    if (!res.ok) {
      setError(data.error ?? "Error al cargar");
      setLoading(false);
      return;
    }
    setForbidden(false);
    setUsers(data.users ?? []);
    setRoles(data.roles ?? []);
    setPermissions(data.permissions ?? []);
    setCurrentUserId(data.currentUserId ?? null);
    setCreatePerms(data.customPermissions ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  function permsForRole(key: string): string[] {
    return roles.find((r) => r.key === key)?.permissions ?? [];
  }

  function togglePerm(
    list: string[],
    setList: (v: string[]) => void,
    key: string,
  ) {
    setList(
      list.includes(key) ? list.filter((k) => k !== key) : [...list, key],
    );
  }

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        email,
        password,
        roleKey,
        permissionKeys: roleKey === "custom" ? createPerms : undefined,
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
    await load();
  }

  function startEdit(u: UserRow) {
    setEditingId(u.id);
    setEditName(u.name);
    setEditRole(u.roleKey ?? "cashier");
    setEditStatus(u.status === "disabled" ? "disabled" : "active");
    setEditPerms(
      u.roleKey === "custom"
        ? (roles.find((r) => r.key === "custom")?.permissions ?? [])
        : permsForRole(u.roleKey ?? "cashier"),
    );
    setError(null);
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
        permissionKeys: editRole === "custom" ? editPerms : undefined,
      }),
    });
    const data = (await res.json()) as { error?: string };
    setEditSaving(false);
    if (!res.ok) {
      setError(data.error ?? "No se pudo guardar");
      return;
    }
    setEditingId(null);
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <header className="sticky top-0 z-10 -mx-4 border-b border-[var(--border)] bg-[var(--background)]/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Usuarios
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Roles y permisos por función (Better Auth + membresía del tenant). Sin
          registro público.
        </p>
      </header>

      {forbidden ? (
        <p className="mt-8 rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-4 py-3 text-sm">
          No tienes permiso para gestionar usuarios (
          <code>members.manage</code>). Pide acceso a un administrador.
        </p>
      ) : (
        <>
          <form
            onSubmit={onCreate}
            className="mt-8 grid gap-3 border-b border-[var(--border)] pb-8 sm:grid-cols-2"
          >
            <h2 className="sm:col-span-2 text-sm font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Crear usuario
            </h2>
            <label className="block text-sm">
              Nombre
              <input
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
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
              />
            </label>
            <label className="block text-sm">
              Rol
              <select
                value={roleKey}
                onChange={(e) => {
                  setRoleKey(e.target.value);
                  if (e.target.value !== "custom") {
                    setCreatePerms(permsForRole(e.target.value));
                  }
                }}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
            <div className="sm:col-span-2 rounded-md border border-[var(--border)] p-3">
              <p className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                Permisos por función
                {roleKey === "custom"
                  ? " (editables)"
                  : " (según rol — solo lectura)"}
              </p>
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {permissions.map((p) => {
                  const checked =
                    roleKey === "custom"
                      ? createPerms.includes(p.key)
                      : permsForRole(roleKey).includes(p.key);
                  return (
                    <li key={p.key}>
                      <label className="flex items-center gap-2 text-sm">
                        <input
                          type="checkbox"
                          disabled={roleKey !== "custom"}
                          checked={checked}
                          onChange={() =>
                            togglePerm(createPerms, setCreatePerms, p.key)
                          }
                        />
                        <span>{p.label}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" disabled={saving}>
                {saving ? "Creando…" : "Crear usuario"}
              </Button>
            </div>
          </form>

          <section className="mt-8">
            <h2 className="text-sm font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Miembros del tenant
            </h2>
            {loading ? (
              <p className="mt-4 text-sm text-[var(--muted-foreground)]">
                Cargando…
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-[var(--border)]">
                {users.map((u) => (
                  <li key={u.id} className="py-4 text-sm">
                    {editingId === u.id ? (
                      <form onSubmit={onSaveEdit} className="grid gap-3 sm:grid-cols-2">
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
                            onChange={(e) => {
                              setEditRole(e.target.value);
                              setEditPerms(permsForRole(e.target.value));
                            }}
                            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                          >
                            {ROLE_OPTIONS.map((r) => (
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
                        <div className="sm:col-span-2 rounded-md border border-[var(--border)] p-3">
                          <p className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                            Permisos
                            {editRole === "custom"
                              ? " (editables)"
                              : " (según rol)"}
                          </p>
                          <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                            {permissions.map((p) => {
                              const checked =
                                editRole === "custom"
                                  ? editPerms.includes(p.key)
                                  : permsForRole(editRole).includes(p.key);
                              return (
                                <li key={p.key}>
                                  <label className="flex items-center gap-2 text-sm">
                                    <input
                                      type="checkbox"
                                      disabled={editRole !== "custom"}
                                      checked={checked}
                                      onChange={() =>
                                        togglePerm(
                                          editPerms,
                                          setEditPerms,
                                          p.key,
                                        )
                                      }
                                    />
                                    <span>{p.label}</span>
                                  </label>
                                </li>
                              );
                            })}
                          </ul>
                        </div>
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
                        <div>
                          <p className="font-medium">
                            {u.name}
                            {u.id === currentUserId ? (
                              <span className="ml-2 text-xs font-normal text-[var(--muted-foreground)]">
                                (tú)
                              </span>
                            ) : null}
                          </p>
                          <p className="text-[var(--muted-foreground)]">
                            {u.email}
                          </p>
                          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                            {u.roleName ?? u.roleKey ?? "—"} ·{" "}
                            {statusLabel(u.status)}
                          </p>
                        </div>
                        <Button
                          type="button"
                          variant="outline"
                          onClick={() => startEdit(u)}
                        >
                          Editar
                        </Button>
                      </div>
                    )}
                  </li>
                ))}
                {!users.length ? (
                  <li className="py-3 text-sm text-[var(--muted-foreground)]">
                    Sin miembros listados
                  </li>
                ) : null}
              </ul>
            )}
          </section>
        </>
      )}

      {error ? (
        <p className="mt-4 text-sm text-red-700">{error}</p>
      ) : null}
    </div>
  );
}
