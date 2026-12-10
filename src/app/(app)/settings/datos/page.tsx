"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

const RESOURCES = [
  { id: "productos", label: "Productos" },
  { id: "categorias", label: "Categorías" },
  { id: "clientes", label: "Clientes" },
  { id: "empleados", label: "Empleados" },
  { id: "proveedores", label: "Proveedores" },
  { id: "descuentos", label: "Descuentos" },
  { id: "modificadores", label: "Modificadores" },
  { id: "tipos_pago", label: "Tipos de pago" },
  { id: "impuestos", label: "Impuestos" },
  { id: "dispositivos_pos", label: "Dispositivos POS" },
  { id: "tiendas", label: "Tiendas" },
  { id: "turnos", label: "Turnos" },
  { id: "recibos", label: "Recibos" },
  { id: "manuales", label: "Manuales" },
] as const;

type ResourceId = (typeof RESOURCES)[number]["id"];

type ProductRow = Record<string, unknown> & {
  variants?: Array<
    Record<string, unknown> & {
      inventory?: Record<string, unknown>[];
    }
  >;
};

export default function DatosSettingsPage() {
  const [resource, setResource] = useState<ResourceId>("productos");
  const [q, setQ] = useState("");
  const [rows, setRows] = useState<ProductRow[]>([]);
  const [editable, setEditable] = useState(false);
  const [writableResource, setWritableResource] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<Record<string, unknown> | null>(null);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [category, setCategory] = useState("general");
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({
      resource,
      limit: "80",
    });
    if (q.trim()) params.set("q", q.trim());
    const res = await fetch(`/api/settings/datos?${params}`);
    const data = (await res.json()) as {
      rows?: ProductRow[];
      editable?: boolean;
      writableResource?: string | null;
      error?: string;
    };
    if (!res.ok) {
      setError(data.error ?? "Error al cargar");
      setLoading(false);
      return;
    }
    setRows(data.rows ?? []);
    setEditable(Boolean(data.editable));
    setWritableResource(data.writableResource ?? null);
    setError(null);
    setLoading(false);
  }, [resource, q]);

  useEffect(() => {
    void load();
  }, [load]);

  const columns = useMemo(() => {
    if (!rows.length) return [] as string[];
    return Object.keys(rows[0]!).filter(
      (k) =>
        k !== "raw" &&
        k !== "meta" &&
        k !== "variants" &&
        k !== "variantCount",
    );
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

  async function onSync() {
    setSyncing(true);
    setError(null);
    try {
      const res = await fetch(
        "/api/integrations/loyverse/sync?mode=inline&kind=backfill",
        { method: "POST" },
      );
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        setError(data.message ?? "Sync falló");
      } else {
        await load();
      }
    } catch {
      setError("No se pudo sincronizar");
    } finally {
      setSyncing(false);
    }
  }

  async function onSoftDeleteRemote(row: Record<string, unknown>) {
    if (!writableResource) return;
    const externalId = String(row.externalId ?? "");
    if (!externalId) return;
    if (
      !confirm(
        `¿Soft-delete en Loyverse (${writableResource}/${externalId})? Esto llama al DELETE oficial.`,
      )
    ) {
      return;
    }
    setSaving(true);
    const res = await fetch("/api/integrations/loyverse/write", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "delete",
        resource: writableResource,
        externalId,
      }),
    });
    setSaving(false);
    const data = (await res.json()) as { error?: string };
    if (!res.ok) {
      setError(data.error ?? "Delete falló");
      return;
    }
    await load();
  }

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-4 py-8 sm:px-6">
      <header className="sticky top-0 z-10 -mx-4 border-b border-[var(--border)] bg-[var(--background)]/95 px-4 py-4 backdrop-blur sm:-mx-6 sm:px-6">
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Gestión de datos
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--muted-foreground)]">
          Tablas Postgres del negocio. Variantes e inventario viven anidados bajo
          Productos. Los mirrors Loyverse se actualizan con sync; el write-back
          usa solo endpoints oficiales.
        </p>

        <div className="mt-4 flex gap-1 overflow-x-auto pb-1">
          {RESOURCES.map((r) => (
            <button
              key={r.id}
              type="button"
              onClick={() => {
                setResource(r.id);
                setEditing(null);
                setExpanded({});
              }}
              className={cn(
                "shrink-0 rounded-md px-3 py-1.5 text-sm",
                resource === r.id
                  ? "bg-[var(--muted)] text-[var(--foreground)]"
                : "text-[var(--muted-foreground)] hover:bg-[var(--muted)]/60",
            )}
          >
            {r.label}
          </button>
        ))}
        </div>
      </header>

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
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={syncing}
          onClick={() => onSync()}
        >
          {syncing ? "Sync…" : "Sync Loyverse"}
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

      <div className="relative mt-4 min-h-0 flex-1 overflow-hidden rounded-md border border-[var(--border)]">
        <div className="max-h-[min(70vh,42rem)] overflow-auto overscroll-contain">
          {loading ? (
            <p className="p-4 text-sm text-[var(--muted-foreground)]">
              Cargando…
            </p>
          ) : rows.length === 0 ? (
            <p className="p-4 text-sm text-[var(--muted-foreground)]">
              Sin filas. Si es un mirror vacío, ejecuta Sync Loyverse.
            </p>
          ) : (
            <table className="min-w-full text-left text-sm">
              <thead className="sticky top-0 z-10 border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--background)_92%,var(--muted))] text-xs uppercase tracking-wide text-[var(--muted-foreground)] backdrop-blur-sm">
                <tr>
                  {resource === "productos" ? (
                    <th className="w-8 px-2 py-2" aria-label="Expandir" />
                  ) : null}
                  {columns.map((c) => (
                    <th
                      key={c}
                      className="whitespace-nowrap px-3 py-2 font-medium"
                    >
                      {c}
                    </th>
                  ))}
                  {editable || writableResource ? (
                    <th className="px-3 py-2 font-medium">Acciones</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {rows.map((row, i) => {
                  const key = String(row.id ?? i);
                  const open = Boolean(expanded[key]);
                  return (
                    <FragmentRow
                      key={key}
                      row={row}
                      columns={columns}
                      resource={resource}
                      open={open}
                      editable={editable}
                      writableResource={writableResource}
                      saving={saving}
                      onToggle={() =>
                        setExpanded((prev) => ({ ...prev, [key]: !open }))
                      }
                      onEdit={() => startEdit(row)}
                      onDeleteManual={() => onDelete(String(row.id))}
                      onSoftDelete={() => onSoftDeleteRemote(row)}
                    />
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      {!editable ? (
        <p className="mt-3 text-xs text-[var(--muted-foreground)]">
          Mirrors: lectura desde Postgres. Write-back (soft-delete) disponible
          cuando el recurso tiene DELETE oficial.
        </p>
      ) : null}

      {error ? <p className="mt-4 text-sm text-red-700">{error}</p> : null}
    </div>
  );
}

function FragmentRow(props: {
  row: ProductRow;
  columns: string[];
  resource: ResourceId;
  open: boolean;
  editable: boolean;
  writableResource: string | null;
  saving: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onDeleteManual: () => void;
  onSoftDelete: () => void;
}) {
  const {
    row,
    columns,
    resource,
    open,
    editable,
    writableResource,
    saving,
    onToggle,
    onEdit,
    onDeleteManual,
    onSoftDelete,
  } = props;
  const variants = Array.isArray(row.variants) ? row.variants : [];

  return (
    <>
      <tr className="align-top">
        {resource === "productos" ? (
          <td className="px-2 py-2">
            <button
              type="button"
              className="inline-flex size-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
              aria-expanded={open}
              aria-label={open ? "Ocultar variantes" : "Ver variantes"}
              onClick={onToggle}
            >
              {open ? (
                <ChevronDown className="size-4" />
              ) : (
                <ChevronRight className="size-4" />
              )}
            </button>
          </td>
        ) : null}
        {columns.map((c) => (
          <td
            key={c}
            className="max-w-[14rem] truncate px-3 py-2"
            title={String(row[c] ?? "")}
          >
            {formatCell(row[c])}
          </td>
        ))}
        {editable || writableResource ? (
          <td className="whitespace-nowrap px-3 py-2">
            {editable ? (
              <>
                <button
                  type="button"
                  className="mr-2 text-xs text-[var(--brand)] hover:underline"
                  onClick={onEdit}
                >
                  Editar
                </button>
                <button
                  type="button"
                  className="text-xs text-red-700 hover:underline"
                  onClick={onDeleteManual}
                >
                  Eliminar
                </button>
              </>
            ) : null}
            {writableResource ? (
              <button
                type="button"
                disabled={saving}
                className="text-xs text-red-700 hover:underline disabled:opacity-50"
                onClick={onSoftDelete}
              >
                Soft-delete Loyverse
              </button>
            ) : null}
          </td>
        ) : null}
      </tr>
      {resource === "productos" && open ? (
        <tr className="bg-[var(--muted)]/25">
          <td
            colSpan={columns.length + 1 + (editable || writableResource ? 1 : 0)}
            className="px-4 py-3"
          >
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Variantes e inventario
            </p>
            {variants.length === 0 ? (
              <p className="text-xs text-[var(--muted-foreground)]">
                Sin variantes en mirror
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-xs">
                  <thead>
                    <tr className="text-[var(--muted-foreground)]">
                      <th className="px-2 py-1">SKU</th>
                      <th className="px-2 py-1">Precio</th>
                      <th className="px-2 py-1">Costo</th>
                      <th className="px-2 py-1">Inventario</th>
                    </tr>
                  </thead>
                  <tbody>
                    {variants.map((v) => (
                      <tr key={String(v.externalId ?? v.id)}>
                        <td className="px-2 py-1">{formatCell(v.sku)}</td>
                        <td className="px-2 py-1">{formatCell(v.price)}</td>
                        <td className="px-2 py-1">{formatCell(v.cost)}</td>
                        <td className="px-2 py-1">
                          {(v.inventory ?? [])
                            .map(
                              (inv) =>
                                `${formatCell(inv.storeExternalId)}: ${formatCell(inv.inStock)}`,
                            )
                            .join(" · ") || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </td>
        </tr>
      ) : null}
    </>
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
