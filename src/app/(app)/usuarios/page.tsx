"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type UserRow = {
  id: string;
  name: string;
  email: string;
  roleKey: string | null;
  roleName: string | null;
  createdAt: string;
};

const ROLE_OPTIONS = [
  { value: "admin", label: "Administrador" },
  { value: "manager", label: "Gerente" },
  { value: "accountant", label: "Contador" },
  { value: "cashier", label: "Cajero" },
  { value: "owner", label: "Propietario" },
] as const;

export default function UsuariosPage() {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [forbidden, setForbidden] = useState(false);
  const [loading, setLoading] = useState(true);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [roleKey, setRoleKey] = useState<string>("cashier");
  const [saving, setSaving] = useState(false);

  async function load() {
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
    const data = (await res.json()) as { users?: UserRow[]; error?: string };
    if (!res.ok) {
      setError(data.error ?? "Error al cargar");
      setLoading(false);
      return;
    }
    setForbidden(false);
    setUsers(data.users ?? []);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, email, password, roleKey }),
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

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="font-[family-name:var(--font-display)] text-2xl">
        Usuarios
      </h1>
      <p className="mt-2 text-sm text-[var(--muted-foreground)]">
        Solo quienes tienen permiso <code>members.manage</code> (Owner/Admin)
        pueden crear usuarios. No hay registro público.
      </p>

      {forbidden ? (
        <p className="mt-8 rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-4 py-3 text-sm">
          No tienes permiso para gestionar usuarios. Pide acceso a un
          administrador.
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
                onChange={(e) => setRoleKey(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              >
                {ROLE_OPTIONS.map((r) => (
                  <option key={r.value} value={r.value}>
                    {r.label}
                  </option>
                ))}
              </select>
            </label>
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
                  <li
                    key={u.id}
                    className="flex flex-wrap items-baseline justify-between gap-2 py-3 text-sm"
                  >
                    <div>
                      <p className="font-medium">{u.name}</p>
                      <p className="text-[var(--muted-foreground)]">
                        {u.email}
                      </p>
                    </div>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      {u.roleName ?? u.roleKey ?? "—"}
                    </p>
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
