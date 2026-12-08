"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";

const RESOURCES = [
  { id: "productos", label: "Productos" },
  { id: "variantes", label: "Variantes" },
  { id: "clientes", label: "Clientes" },
  { id: "empleados", label: "Empleados" },
  { id: "inventario", label: "Inventario" },
  { id: "recibos", label: "Recibos" },
  { id: "manuales", label: "Manuales" },
] as const;

type ResourceId = (typeof RESOURCES)[number]["id"];

export default function DatosSettingsPage() {
  const [resource, setResource] = useState<ResourceId>("productos");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [editable, setEditable] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState("general");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({
      resource,
      limit: "80",
    });
    if (q.trim()) params.set("q", q.trim());
    const res = await fetch(`/api/settings/datos?${params}`);
    const data = (await res.json()) as {
      rows?: Record<string, unknown>[];
      editable?: boolean;
      error?: string;
    };
    if (!res.ok) {
      setError(data.error ?? "Error al cargar");
      setLoading(false);
      return;
    }
    setRows(data.rows ?? []);
    setEditable(Boolean(data.editable));
    setError(null);
    setLoading(false);
  }, [resource, q]);

  useEffect(() => {
    void load();
  }, [load]);

  const columns = useMemo(() => {
    if (!rows.length) return [] as string[];
    return Object.keys(rows[0]!).filter((k) => k !== "raw" && k !== "meta");
  }, [rows]);

  function startCreate() {
    setEditing({ id: null });
    setTitle("");
    setBody("");
    setCategory("general");
  }

  function startEdit(row: Record<string, unknown>) {
    setEditing(row);
    setTitle(String(row.title ?? ""));
    setBody(String(row.body ?? ""));
    setCategory(String(row.category ?? "general"));
  }

  async function onSave(e: React.FormEvent) {
    e.preventDefault();
    if (!editable) return;
    setSaving(true);
    const res = await fetch("/api/settings/datos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: editing?.id ? String(editing.id) : undefined,
        title,
        body,
        category,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      const data = (await res.json()) as { error?: string };
      setError(data.error ?? "No se pudo guardar");
      return;
    }
    setEditing(null);
    await load();
  }

  async function onDelete(id: string) {
    if (!confirm("¿Eliminar este registro manual?")) return;
    await fetch(`/api/settings/datos?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await load();
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col px-4 py-8 sm:px-6">
      <h1 className="font-[family-name:var(--font-display)] text-2xl">
        Gestión de datos
      </h1>
      <p className="mt-2 max-w-2xl text-sm text-[var(--muted-foreground)]">
        Vista tipo tabla de los registros en Postgres. Los mirrors de Loyverse
        son de solo lectura (se actualizan con sync). Los registros manuales se
        pueden crear y editar aquí.
      </p>

      <div className="mt-6 flex flex-wrap gap-1 border-b border-[var(--border)] pb-2">
        {RESOURCES.map((r) => (
          <button
            key={r.id}
            type="button"
            onClick={() => {
              setResource(r.id);
              setEditing(null);
            }}
            className={
              resource === r.id
                ? "rounded-md bg-[var(--muted)] px-3 py-1.5 text-sm"
                : "rounded-md px-3 py-1.5 text-sm text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60"
            }
          >
            {r.label}
          </button>
        ))}
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar…"
          className="min-w-[12rem] flex-1 rounded-md border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
        />
        <Button type="button" variant="outline" size="sm" onClick={() => load()}>
          Buscar
        </Button>
        {editable ? (
          <Button type="button" size="sm" onClick={startCreate}>
            Nuevo
          </Button>
        ) : null}
      </div>

      {editable && editing ? (
        <form
          onSubmit={onSave}
          className="mt-4 space-y-3 rounded-md border border-[var(--border)] p-4"
        >
          <p className="text-sm font-medium">
            {editing.id ? "Editar registro manual" : "Nuevo registro manual"}
          </p>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Título"
            className="w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
          >
            <option value="general">General</option>
            <option value="gastos">Gastos</option>
            <option value="inventario">Inventario</option>
            <option value="notas">Notas</option>
          </select>
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={3}
            placeholder="Detalle"
            className="w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={saving}>
              {saving ? "Guardando…" : "Guardar"}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => setEditing(null)}
            >
              Cancelar
            </Button>
          </div>
        </form>
      ) : null}

      <div className="mt-4 overflow-x-auto rounded-md border border-[var(--border)]">
        {loading ? (
          <p className="p-4 text-sm text-[var(--muted-foreground)]">
            Cargando…
          </p>
        ) : rows.length === 0 ? (
          <p className="p-4 text-sm text-[var(--muted-foreground)]">
            Sin filas. Si es un mirror vacío, ejecuta sync Loyverse.
          </p>
        ) : (
          <table className="min-w-full text-left text-sm">
            <thead className="border-b border-[var(--border)] bg-[var(--muted)]/40 text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
              <tr>
                {columns.map((c) => (
                  <th key={c} className="whitespace-nowrap px-3 py-2 font-medium">
                    {c}
                  </th>
                ))}
                {editable ? (
                  <th className="px-3 py-2 font-medium">Acciones</th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--border)]">
              {rows.map((row, i) => (
                <tr key={String(row.id ?? i)} className="align-top">
                  {columns.map((c) => (
                    <td
                      key={c}
                      className="max-w-[14rem] truncate px-3 py-2"
                      title={String(row[c] ?? "")}
                    >
                      {formatCell(row[c])}
                    </td>
                  ))}
                  {editable ? (
                    <td className="whitespace-nowrap px-3 py-2">
                      <button
                        type="button"
                        className="mr-2 text-xs text-[var(--brand)] hover:underline"
                        onClick={() => startEdit(row)}
                      >
                        Editar
                      </button>
                      <button
                        type="button"
                        className="text-xs text-red-700 hover:underline"
                        onClick={() => onDelete(String(row.id))}
                      >
                        Eliminar
                      </button>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {!editable ? (
        <p className="mt-3 text-xs text-[var(--muted-foreground)]">
          Solo lectura — origen Loyverse sync. Usa Integraciones → sync para
          actualizar.
        </p>
      ) : null}

      {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}

function formatCell(v: unknown): string {
  if (v == null) return "—";
  if (typeof v === "object") {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  return String(v);
}
