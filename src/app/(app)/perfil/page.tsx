"use client";

import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  SETTINGS_CONTENT_TOP,
  SETTINGS_STICKY_HEADER,
  SETTINGS_SUBTITLE,
} from "@/components/settings/settings-chrome";

export default function PerfilPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [roleLabel, setRoleLabel] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const res = await fetch("/api/me");
    const data = (await res.json()) as {
      name?: string;
      email?: string;
      roleLabel?: string;
      error?: string;
    };
    if (!res.ok) {
      setError(data.error ?? "No se pudo cargar el perfil");
      setLoading(false);
      return;
    }
    setName(data.name ?? "");
    setEmail(data.email ?? "");
    setRoleLabel(data.roleLabel ?? null);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);
    const res = await fetch("/api/me", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name,
        email,
        password: password.trim() ? password : undefined,
      }),
    });
    const data = (await res.json()) as {
      error?: string;
      user?: { name?: string; email?: string };
    };
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "No se pudo guardar");
      return;
    }
    if (data.user?.name) setName(data.user.name);
    if (data.user?.email) setEmail(data.user.email);
    setPassword("");
    setMessage("Perfil actualizado.");
  }

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-6xl flex-1 flex-col px-4 pb-8 pt-4 sm:px-6">
      <header className={SETTINGS_STICKY_HEADER}>
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Mi perfil
        </h1>
        <p className={SETTINGS_SUBTITLE}>
          Actualiza tu nombre, email y contraseña. Los cambios aplican a tu
          cuenta en este tenant.
          {roleLabel ? (
            <>
              {" "}
              Rol actual: <span className="font-medium">{roleLabel}</span>.
            </>
          ) : null}
        </p>
      </header>

      {loading ? (
        <p className={`${SETTINGS_CONTENT_TOP} text-sm text-[var(--muted-foreground)]`}>
          Cargando…
        </p>
      ) : (
        <form
          onSubmit={onSave}
          className={`${SETTINGS_CONTENT_TOP} max-w-lg space-y-4`}
        >
          {message ? (
            <p className="rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
              {message}
            </p>
          ) : null}
          {error ? <p className="text-sm text-red-700">{error}</p> : null}

          <label className="block text-sm">
            Nombre
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              autoComplete="name"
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
              autoComplete="email"
            />
          </label>

          <label className="block text-sm">
            Nueva contraseña
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={8}
              placeholder="Dejar vacío para no cambiar"
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              autoComplete="new-password"
            />
            <span className="mt-1 block text-xs text-[var(--muted-foreground)]">
              Mínimo 8 caracteres si la cambias.
            </span>
          </label>

          <div className="flex flex-wrap gap-2 pt-1">
            <Button type="submit" disabled={saving}>
              {saving ? "Guardando…" : "Guardar cambios"}
            </Button>
          </div>
        </form>
      )}
    </div>
  );
}
