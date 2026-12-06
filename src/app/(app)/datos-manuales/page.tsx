"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";

type Entry = {
  id: string;
  category: string;
  title: string;
  body: string | null;
  updatedAt: string;
};

export default function DatosManualesPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState("general");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    const res = await fetch("/api/manual-entries");
    const data = (await res.json()) as { entries?: Entry[]; error?: string };
    if (!res.ok) {
      setError(data.error ?? "Error al cargar");
      setLoading(false);
      return;
    }
    setEntries(data.entries ?? []);
    setError(null);
    setLoading(false);
  }

  useEffect(() => {
    void load();
  }, []);

  async function onCreate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    const res = await fetch("/api/manual-entries", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, body, category }),
    });
    const data = (await res.json()) as { error?: string };
    setSaving(false);
    if (!res.ok) {
      setError(data.error ?? "No se pudo guardar");
      return;
    }
    setTitle("");
    setBody("");
    setCategory("general");
    await load();
  }

  async function onDelete(id: string) {
    if (!confirm("¿Eliminar este registro?")) return;
    await fetch(`/api/manual-entries?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await load();
  }

  return (
    <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
      <h1 className="font-[family-name:var(--font-display)] text-2xl">
        Datos manuales
      </h1>
      <p className="mt-2 text-sm text-[var(--muted-foreground)]">
        Registros del negocio que no vienen de Loyverse (notas, ajustes,
        hechos offline). El chat puede mencionarlos como contexto local.
      </p>

      <form onSubmit={onCreate} className="mt-8 space-y-3 border-b border-[var(--border)] pb-8">
        <label className="block text-sm">
          Título
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
          />
        </label>
        <label className="block text-sm">
          Categoría
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
          >
            <option value="general">General</option>
            <option value="gastos">Gastos</option>
            <option value="inventario">Inventario</option>
            <option value="notas">Notas</option>
          </select>
        </label>
        <label className="block text-sm">
          Detalle
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={4}
            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
          />
        </label>
        <Button type="submit" disabled={saving}>
          {saving ? "Guardando…" : "Guardar"}
        </Button>
      </form>

      <section className="mt-8">
        {loading ? (
          <p className="text-sm text-[var(--muted-foreground)]">Cargando…</p>
        ) : (
          <ul className="divide-y divide-[var(--border)]">
            {entries.map((en) => (
              <li key={en.id} className="flex items-start justify-between gap-4 py-4">
                <div>
                  <p className="text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                    {en.category}
                  </p>
                  <p className="font-medium">{en.title}</p>
                  {en.body ? (
                    <p className="mt-1 whitespace-pre-wrap text-sm text-[var(--muted-foreground)]">
                      {en.body}
                    </p>
                  ) : null}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => onDelete(en.id)}
                >
                  Eliminar
                </Button>
              </li>
            ))}
            {!entries.length ? (
              <li className="py-4 text-sm text-[var(--muted-foreground)]">
                Aún no hay datos manuales
              </li>
            ) : null}
          </ul>
        )}
      </section>

      {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}
