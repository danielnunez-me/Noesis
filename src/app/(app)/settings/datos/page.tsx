"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Columns3,
  ListFilter,
  Search,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SETTINGS_CONTENT_TOP,
  SETTINGS_PAGE_HEADER,
  SETTINGS_SUBTITLE,
} from "@/components/settings/settings-chrome";
import {
  applyDatosFilters,
  collectProductosFilterOptions,
  countActiveDatosFilters,
  DatosFilterDrawer,
  EMPTY_DATOS_FILTERS,
  type DatosFilters,
} from "@/components/settings/datos-filter-drawer";
import { SettingsTabStrip } from "@/components/settings/settings-tab-strip";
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

type SortDir = "asc" | "desc";

const PAGE_SIZES = [10, 25, 50, 100] as const;
const HIDDEN_KEYS = new Set([
  "raw",
  "meta",
  "variants",
  "variantCount",
  "tenantId",
  "connectionId",
  "hasRealVariants",
  "inventoryByStore",
  "categoryExternalId",
  "taxExternalIds",
  "modifierExternalIds",
  "option1Name",
  "option2Name",
  "option3Name",
]);

const PRODUCTOS_COL_ORDER = [
  "name",
  "sku",
  "barcode",
  "category",
  "price",
  "cost",
  "inventory",
  "taxes",
  "modifiers",
  "trackStock",
  "description",
  "updatedAt",
  "deletedAt",
  "externalId",
  "id",
];

const COLS_STORAGE_PREFIX = "noesis-datos-cols:v1:";

function stripHtml(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

/** One store → qty only; multiple → "Store: qty". */
function formatInventoryLevels(
  levels: Array<{ storeName?: unknown; storeExternalId?: unknown; inStock?: unknown }>,
): string {
  if (!levels.length) return "—";
  if (levels.length === 1) {
    const n = levels[0]?.inStock;
    return n == null || n === "" ? "—" : String(n);
  }
  return (
    levels
      .map((inv) => {
        const store = inv.storeName ?? inv.storeExternalId;
        const qty = inv.inStock == null || inv.inStock === "" ? "—" : String(inv.inStock);
        return `${store ?? "—"}: ${qty}`;
      })
      .join(" · ") || "—"
  );
}

function isDescriptionKey(key: string) {
  return key.toLowerCase() === "description" || key.toLowerCase() === "descripcion";
}

function formatCell(key: string, v: unknown): string {
  if (v == null) return "—";
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (typeof v === "object") {
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  const raw = String(v);
  if (isDescriptionKey(key)) return stripHtml(raw) || "—";
  return raw;
}

function compareValues(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") {
    return Number(a) - Number(b);
  }
  const as =
    typeof a === "object" ? JSON.stringify(a) : String(a).toLowerCase();
  const bs =
    typeof b === "object" ? JSON.stringify(b) : String(b).toLowerCase();
  return as.localeCompare(bs, "es", { numeric: true, sensitivity: "base" });
}

function readVisibleCols(resource: ResourceId, all: string[]): string[] {
  if (typeof window === "undefined") return all;
  try {
    const raw = window.localStorage.getItem(`${COLS_STORAGE_PREFIX}${resource}`);
    if (!raw) return all;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return all;
    const allowed = parsed.filter(
      (k): k is string => typeof k === "string" && all.includes(k),
    );
    return allowed.length ? allowed : all;
  } catch {
    return all;
  }
}

function persistVisibleCols(resource: ResourceId, cols: string[]) {
  try {
    window.localStorage.setItem(
      `${COLS_STORAGE_PREFIX}${resource}`,
      JSON.stringify(cols),
    );
  } catch {
    /* ignore */
  }
}

/** Map UI resource → Loyverse API collection + editable fields (official only). */
function loyverseEditSpec(writable: string | null): {
  resource: string;
  fields: { key: string; label: string; type?: "text" | "textarea" | "number" | "checkbox" }[];
  toPayload: (draft: Record<string, string | boolean>) => Record<string, unknown>;
} | null {
  if (!writable) return null;
  if (writable === "items") {
    return {
      resource: "items",
      fields: [
        { key: "name", label: "Nombre" },
        { key: "description", label: "Descripción", type: "textarea" },
        { key: "categoryExternalId", label: "ID categoría" },
        { key: "trackStock", label: "Controlar stock", type: "checkbox" },
      ],
      toPayload: (d) => ({
        id: d.externalId,
        item_name: d.name,
        description: d.description || null,
        category_id: d.categoryExternalId || null,
        track_stock: Boolean(d.trackStock),
      }),
    };
  }
  if (writable === "categories") {
    return {
      resource: "categories",
      fields: [
        { key: "name", label: "Nombre" },
        { key: "color", label: "Color" },
      ],
      toPayload: (d) => ({
        id: d.externalId,
        name: d.name,
        color: d.color || null,
      }),
    };
  }
  if (writable === "customers") {
    return {
      resource: "customers",
      fields: [
        { key: "name", label: "Nombre" },
        { key: "email", label: "Email" },
        { key: "phoneNumber", label: "Teléfono" },
      ],
      toPayload: (d) => ({
        id: d.externalId,
        name: d.name,
        email: d.email || null,
        phone_number: d.phoneNumber || null,
      }),
    };
  }
  if (writable === "suppliers") {
    return {
      resource: "suppliers",
      fields: [
        { key: "name", label: "Nombre" },
        { key: "contact", label: "Contacto" },
        { key: "email", label: "Email" },
        { key: "phoneNumber", label: "Teléfono" },
      ],
      toPayload: (d) => ({
        id: d.externalId,
        name: d.name,
        contact: d.contact || null,
        email: d.email || null,
        phone_number: d.phoneNumber || null,
      }),
    };
  }
  if (writable === "discounts") {
    return {
      resource: "discounts",
      fields: [
        { key: "name", label: "Nombre" },
        { key: "type", label: "Tipo" },
        { key: "discountPercent", label: "Porcentaje", type: "number" },
        { key: "discountAmount", label: "Monto", type: "number" },
      ],
      toPayload: (d) => {
        const payload: Record<string, unknown> = {
          id: d.externalId,
          name: d.name,
          type: d.type || "FIXED_PERCENT",
        };
        if (String(d.discountPercent).trim()) {
          payload.discount_percent = Number(d.discountPercent);
        }
        if (String(d.discountAmount).trim()) {
          payload.discount_amount = Number(d.discountAmount);
        }
        return payload;
      },
    };
  }
  if (writable === "modifiers") {
    return {
      resource: "modifiers",
      fields: [{ key: "name", label: "Nombre" }],
      toPayload: (d) => ({ id: d.externalId, name: d.name }),
    };
  }
  if (writable === "taxes") {
    return {
      resource: "taxes",
      fields: [
        { key: "name", label: "Nombre" },
        { key: "type", label: "Tipo" },
        { key: "rate", label: "Tasa", type: "number" },
      ],
      toPayload: (d) => ({
        id: d.externalId,
        name: d.name,
        type: d.type || null,
        rate: String(d.rate).trim() ? Number(d.rate) : null,
      }),
    };
  }
  if (writable === "pos_devices") {
    return {
      resource: "pos_devices",
      fields: [
        { key: "name", label: "Nombre" },
        { key: "storeExternalId", label: "ID tienda" },
      ],
      toPayload: (d) => ({
        id: d.externalId,
        name: d.name,
        store_id: d.storeExternalId || null,
      }),
    };
  }
  return null;
}

export default function DatosSettingsPage() {
  const [resource, setResource] = useState<ResourceId>("productos");
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<DatosFilters>(EMPTY_DATOS_FILTERS);
  const [filterDraft, setFilterDraft] =
    useState<DatosFilters>(EMPTY_DATOS_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [rows, setRows] = useState<ProductRow[]>([]);
  const [editable, setEditable] = useState(false);
  const [writableResource, setWritableResource] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(25);
  const [visibleCols, setVisibleCols] = useState<string[]>([]);
  const [colsOpen, setColsOpen] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<"manual" | "loyverse">("manual");
  const [editingRow, setEditingRow] = useState<Record<string, unknown> | null>(
    null,
  );
  const [manualTitle, setManualTitle] = useState("");
  const [manualBody, setManualBody] = useState("");
  const [manualCategory, setManualCategory] = useState("general");
  const [loyDraft, setLoyDraft] = useState<Record<string, string | boolean>>(
    {},
  );
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const params = new URLSearchParams({
      resource,
      limit: "1000",
    });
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
  }, [resource]);

  useEffect(() => {
    void load();
  }, [load]);

  const allColumns = useMemo(() => {
    if (!rows.length) return [] as string[];
    const keys = new Set<string>();
    for (const row of rows.slice(0, 40)) {
      for (const k of Object.keys(row)) {
        if (!HIDDEN_KEYS.has(k)) keys.add(k);
      }
    }
    const list = Array.from(keys);
    if (resource !== "productos") return list;
    const rank = new Map(PRODUCTOS_COL_ORDER.map((k, i) => [k, i]));
    return list.sort((a, b) => {
      const ai = rank.get(a) ?? 1000;
      const bi = rank.get(b) ?? 1000;
      if (ai !== bi) return ai - bi;
      return a.localeCompare(b);
    });
  }, [rows, resource]);

  useEffect(() => {
    setPage(1);
    setSortKey(null);
    setSortDir("asc");
    setColsOpen(false);
    setQuery("");
    setFilters(EMPTY_DATOS_FILTERS);
    setFilterDraft(EMPTY_DATOS_FILTERS);
    setFilterOpen(false);
  }, [resource]);

  useEffect(() => {
    if (!allColumns.length) return;
    setVisibleCols((prev) => {
      // First load for this tab / after schema change: hydrate from storage.
      if (!prev.length) return readVisibleCols(resource, allColumns);
      const kept = prev.filter((c) => allColumns.includes(c));
      return kept.length ? kept : allColumns;
    });
  }, [resource, allColumns]);

  useEffect(() => {
    if (!allColumns.length || !visibleCols.length) return;
    persistVisibleCols(resource, visibleCols);
  }, [resource, visibleCols, allColumns]);

  const displayColumns = useMemo(() => {
    if (!visibleCols.length) return allColumns;
    return visibleCols.filter((c) => allColumns.includes(c));
  }, [visibleCols, allColumns]);

  const activeFilterCount = countActiveDatosFilters(filters, resource);

  const productosFilterOptions = useMemo(
    () =>
      resource === "productos"
        ? collectProductosFilterOptions(rows as Record<string, unknown>[])
        : { categories: [], stores: [] },
    [resource, rows],
  );

  const filteredSorted = useMemo(() => {
    let list = applyDatosFilters(rows, filters, resource) as ProductRow[];
    const needle = query.trim().toLowerCase();
    if (needle) {
      list = list.filter((row) =>
        displayColumns.some((c) =>
          formatCell(c, row[c]).toLowerCase().includes(needle),
        ),
      );
    }
    if (sortKey) {
      const key = sortKey;
      list = [...list].sort((a, b) => {
        const cmp = compareValues(a[key], b[key]);
        return sortDir === "asc" ? cmp : -cmp;
      });
    }
    return list;
  }, [rows, query, filters, resource, displayColumns, sortKey, sortDir]);

  const total = filteredSorted.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredSorted.slice(start, start + pageSize);
  }, [filteredSorted, safePage, pageSize]);

  const rangeStart = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, total);

  const loySpec = loyverseEditSpec(writableResource);
  const canEditRow = Boolean(editable || loySpec);

  function toggleSort(col: string) {
    if (sortKey !== col) {
      setSortKey(col);
      setSortDir("asc");
      return;
    }
    setSortDir((d) => (d === "asc" ? "desc" : "asc"));
  }

  function toggleColumn(col: string) {
    setVisibleCols((prev) => {
      const base = prev.length ? prev : allColumns;
      if (base.includes(col)) {
        if (base.length <= 1) return base;
        return base.filter((c) => c !== col);
      }
      return [...base, col];
    });
  }

  function closeDrawer() {
    setDrawerOpen(false);
    setEditingRow(null);
  }

  function openFilterDrawer() {
    setFilterDraft(filters);
    setColsOpen(false);
    closeDrawer();
    setFilterOpen(true);
  }

  function closeFilterDrawer() {
    setFilterOpen(false);
  }

  function applyFilterDrawer() {
    setFilters(filterDraft);
    setPage(1);
    setFilterOpen(false);
  }

  function clearFilterDrawer() {
    setFilterDraft(EMPTY_DATOS_FILTERS);
    setFilters(EMPTY_DATOS_FILTERS);
    setPage(1);
    setFilterOpen(false);
  }

  function openCreateManual() {
    setDrawerMode("manual");
    setEditingRow({ id: null });
    setManualTitle("");
    setManualBody("");
    setManualCategory("general");
    setFilterOpen(false);
    setDrawerOpen(true);
    setMessage(null);
    setError(null);
  }

  function openEdit(row: Record<string, unknown>) {
    setMessage(null);
    setError(null);
    setColsOpen(false);
    setFilterOpen(false);
    if (editable) {
      setDrawerMode("manual");
      setEditingRow(row);
      setManualTitle(String(row.title ?? ""));
      setManualBody(String(row.body ?? ""));
      setManualCategory(String(row.category ?? "general"));
      setDrawerOpen(true);
      return;
    }
    if (!loySpec) return;
    const draft: Record<string, string | boolean> = {
      externalId: String(row.externalId ?? ""),
    };
    for (const f of loySpec.fields) {
      const val = row[f.key];
      if (f.type === "checkbox") {
        draft[f.key] = Boolean(val);
      } else if (f.key === "description") {
        draft[f.key] = stripHtml(String(val ?? ""));
      } else {
        draft[f.key] = val == null ? "" : String(val);
      }
    }
    setDrawerMode("loyverse");
    setEditingRow(row);
    setLoyDraft(draft);
    setDrawerOpen(true);
  }

  useEffect(() => {
    if (!drawerOpen && !colsOpen && !filterOpen) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (filterOpen) closeFilterDrawer();
      else if (drawerOpen) closeDrawer();
      else setColsOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, colsOpen, filterOpen]);

  async function onSaveDrawer(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setMessage(null);

    if (drawerMode === "manual") {
      const res = await fetch("/api/settings/datos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: editingRow?.id ? String(editingRow.id) : undefined,
          title: manualTitle,
          body: manualBody,
          category: manualCategory,
        }),
      });
      setSaving(false);
      if (!res.ok) {
        const data = (await res.json()) as { error?: string };
        setError(data.error ?? "No se pudo guardar");
        return;
      }
      setMessage("Registro manual guardado.");
      closeDrawer();
      await load();
      return;
    }

    if (!loySpec) {
      setSaving(false);
      return;
    }
    const payload = loySpec.toPayload(loyDraft);
    const res = await fetch("/api/integrations/loyverse/write", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "upsert",
        resource: loySpec.resource,
        payload,
      }),
    });
    setSaving(false);
    const data = (await res.json()) as { error?: string; ok?: boolean };
    if (!res.ok || data.ok === false) {
      setError(data.error ?? "No se pudo guardar en Loyverse");
      return;
    }
    setMessage("Cambios enviados a Loyverse (API oficial).");
    closeDrawer();
    await load();
  }

  async function onDelete(id: string) {
    if (!confirm("¿Eliminar este registro manual?")) return;
    await fetch(`/api/settings/datos?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    await load();
  }

  async function onSoftDeleteRemote(row: Record<string, unknown>) {
    if (!writableResource) return;
    const externalId = String(row.externalId ?? "");
    if (!externalId) return;
    if (
      !confirm(
        `¿Eliminar en Loyverse (${writableResource}/${externalId})? Usa el DELETE oficial.`,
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
    setMessage("Eliminación enviada a Loyverse.");
    await load();
  }

  return (
    <div className="relative flex w-full flex-1 flex-col">
      <header className={SETTINGS_PAGE_HEADER}>
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Gestión de datos
        </h1>
        <p className={`${SETTINGS_SUBTITLE} max-w-2xl`}>
          Revisa y organiza la información de tu negocio. Los cambios en
          Loyverse se hacen solo con la API oficial.
        </p>
        <SettingsTabStrip
          aria-label="Recursos de datos"
          items={RESOURCES.map((r) => ({ id: r.id, label: r.label }))}
          value={resource}
          onChange={(id) => {
            setResource(id as ResourceId);
            setExpanded({});
            closeDrawer();
            setMessage(null);
          }}
        />
      </header>

      <div className={`${SETTINGS_CONTENT_TOP} flex items-center gap-2`}>
        <label className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]"
            aria-hidden
          />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Buscar…"
            className="h-10 w-full rounded-md border border-[var(--border)] bg-transparent py-2 pl-9 pr-3 text-sm"
            aria-label="Buscar en la tabla"
          />
        </label>
        <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-10 px-2.5 sm:px-3"
            aria-label={
              activeFilterCount > 0
                ? `Filtros (${activeFilterCount} activos)`
                : "Filtros"
            }
            aria-expanded={filterOpen}
            aria-haspopup="dialog"
            onClick={openFilterDrawer}
          >
            <ListFilter className="size-4" aria-hidden />
            <span className="hidden min-[400px]:inline" aria-hidden>
              Filtros
            </span>
            {activeFilterCount > 0 ? (
              <span className="inline-flex min-w-5 items-center justify-center rounded-md bg-[var(--foreground)] px-1.5 text-[10px] font-medium text-[var(--background)] min-[400px]:ml-1">
                {activeFilterCount}
              </span>
            ) : null}
          </Button>
          <div className="relative">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10 px-2.5 sm:px-3"
              aria-label="Columnas"
              aria-expanded={colsOpen}
              onClick={() => setColsOpen((v) => !v)}
            >
              <Columns3 className="size-4" aria-hidden />
              <span className="hidden min-[400px]:inline" aria-hidden>
                Columnas
              </span>
            </Button>
            {colsOpen ? (
              <div className="absolute right-0 z-30 mt-1 max-h-64 w-56 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--background)] p-2 shadow-lg">
                <p className="px-1 pb-1 text-xs text-[var(--muted-foreground)]">
                  Mostrar u ocultar (se guarda por pestaña)
                </p>
                {allColumns.map((c) => (
                  <label
                    key={c}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-[var(--muted)]/50"
                  >
                    <input
                      type="checkbox"
                      checked={displayColumns.includes(c)}
                      onChange={() => toggleColumn(c)}
                    />
                    <span className="truncate font-mono text-xs">{c}</span>
                  </label>
                ))}
              </div>
            ) : null}
          </div>
          {editable ? (
            <Button type="button" size="sm" className="h-10" onClick={openCreateManual}>
              Nuevo
            </Button>
          ) : null}
        </div>
      </div>

      {message ? (
        <p className="mt-3 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          {message}
        </p>
      ) : null}
      {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}

      <div className="relative mt-4 min-h-0 flex-1 overflow-hidden rounded-lg border border-[var(--border)]">
        <div className="max-h-[min(70vh,42rem)] overflow-x-auto overflow-y-auto overscroll-contain">
          {loading ? (
            <p className="p-4 text-sm text-[var(--muted-foreground)]">
              Cargando…
            </p>
          ) : pageRows.length === 0 ? (
            <p className="p-4 text-sm text-[var(--muted-foreground)]">
              Sin filas. Ajusta la búsqueda o los filtros.
            </p>
          ) : (
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--background)_92%,var(--muted))] text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                <tr>
                  {resource === "productos" ? (
                    <th className="w-8 px-2 py-2" aria-label="Expandir" />
                  ) : null}
                  {displayColumns.map((c) => {
                    const active = sortKey === c;
                    return (
                      <th key={c} className="whitespace-nowrap px-2 py-2 font-medium">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-[var(--muted)]/70 hover:text-[var(--foreground)]"
                          onClick={() => toggleSort(c)}
                        >
                          {c}
                          {active ? (
                            sortDir === "asc" ? (
                              <ArrowUp className="size-3.5" aria-hidden />
                            ) : (
                              <ArrowDown className="size-3.5" aria-hidden />
                            )
                          ) : (
                            <ArrowUpDown className="size-3.5 opacity-40" aria-hidden />
                          )}
                        </button>
                      </th>
                    );
                  })}
                  {canEditRow || writableResource ? (
                    <th className="px-3 py-2 font-medium">
                      <span className="sr-only">Acciones</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {pageRows.map((row, i) => {
                  const key = String(row.id ?? i);
                  const open = Boolean(expanded[key]);
                  return (
                    <FragmentRow
                      key={key}
                      row={row}
                      columns={displayColumns}
                      resource={resource}
                      open={open}
                      canEdit={canEditRow}
                      writableResource={writableResource}
                      saving={saving}
                      onToggle={() =>
                        setExpanded((prev) => ({ ...prev, [key]: !open }))
                      }
                      onEdit={() => openEdit(row)}
                      onDeleteManual={() => onDelete(String(row.id))}
                      onSoftDelete={() => void onSoftDeleteRemote(row)}
                      editableManual={editable}
                    />
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-sm">
        <p className="text-[var(--muted-foreground)]">
          {total === 0
            ? "0 registros"
            : `Mostrando ${rangeStart}–${rangeEnd} de ${total}`}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
            Por página
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value) as (typeof PAGE_SIZES)[number]);
                setPage(1);
              }}
              className="h-8 rounded-md border border-[var(--border)] bg-transparent px-2 text-sm text-[var(--foreground)]"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={safePage <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            Anterior
          </Button>
          <span className="text-xs text-[var(--muted-foreground)]">
            Página {safePage} / {pageCount}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={safePage >= pageCount}
            onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
          >
            Siguiente
          </Button>
        </div>
      </div>

      <DatosFilterDrawer
        open={filterOpen}
        resource={resource}
        resourceLabel={
          RESOURCES.find((r) => r.id === resource)?.label ?? resource
        }
        draft={filterDraft}
        onDraftChange={setFilterDraft}
        onApply={applyFilterDrawer}
        onClear={clearFilterDrawer}
        onClose={closeFilterDrawer}
        filterOptions={
          resource === "productos" ? productosFilterOptions : undefined
        }
      />

      {drawerOpen ? (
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
                {drawerMode === "manual"
                  ? editingRow?.id
                    ? "Editar registro"
                    : "Nuevo registro"
                  : "Editar en Loyverse"}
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
              onSubmit={(e) => void onSaveDrawer(e)}
              className="flex min-h-0 flex-1 flex-col"
            >
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
                {drawerMode === "manual" ? (
                  <>
                    <label className="block text-sm">
                      Título
                      <input
                        required
                        value={manualTitle}
                        onChange={(e) => setManualTitle(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                      />
                    </label>
                    <label className="block text-sm">
                      Categoría
                      <select
                        value={manualCategory}
                        onChange={(e) => setManualCategory(e.target.value)}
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
                        value={manualBody}
                        onChange={(e) => setManualBody(e.target.value)}
                        rows={4}
                        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                      />
                    </label>
                  </>
                ) : (
                  <>
                    <p className="text-xs text-[var(--muted-foreground)]">
                      Se guarda con el endpoint oficial de Loyverse (
                      <code>{loySpec?.resource}</code>). No inventamos APIs.
                    </p>
                    {loySpec?.fields.map((f) =>
                      f.type === "checkbox" ? (
                        <label
                          key={f.key}
                          className="flex items-center justify-between gap-3 rounded-md border border-[var(--border)] px-3 py-3 text-sm"
                        >
                          <span>{f.label}</span>
                          <input
                            type="checkbox"
                            checked={Boolean(loyDraft[f.key])}
                            onChange={(e) =>
                              setLoyDraft((d) => ({
                                ...d,
                                [f.key]: e.target.checked,
                              }))
                            }
                          />
                        </label>
                      ) : f.type === "textarea" ? (
                        <label key={f.key} className="block text-sm">
                          {f.label}
                          <textarea
                            value={String(loyDraft[f.key] ?? "")}
                            onChange={(e) =>
                              setLoyDraft((d) => ({
                                ...d,
                                [f.key]: e.target.value,
                              }))
                            }
                            rows={4}
                            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                          />
                        </label>
                      ) : (
                        <label key={f.key} className="block text-sm">
                          {f.label}
                          <input
                            type={f.type === "number" ? "number" : "text"}
                            value={String(loyDraft[f.key] ?? "")}
                            onChange={(e) =>
                              setLoyDraft((d) => ({
                                ...d,
                                [f.key]: e.target.value,
                              }))
                            }
                            className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                          />
                        </label>
                      ),
                    )}
                  </>
                )}
              </div>
              <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 py-3">
                <Button type="submit" disabled={saving}>
                  {saving ? "Guardando…" : "Guardar"}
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

function FragmentRow(props: {
  row: ProductRow;
  columns: string[];
  resource: ResourceId;
  open: boolean;
  canEdit: boolean;
  editableManual: boolean;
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
    canEdit,
    editableManual,
    writableResource,
    saving,
    onToggle,
    onEdit,
    onDeleteManual,
    onSoftDelete,
  } = props;
  const variants = Array.isArray(row.variants) ? row.variants : [];
  const hasRealVariants = Boolean(row.hasRealVariants) && variants.length > 0;
  const showActions = canEdit || Boolean(writableResource);

  return (
    <>
      <tr className="align-top hover:bg-[var(--muted)]/20">
        {resource === "productos" ? (
          <td className="px-2 py-2">
            {hasRealVariants ? (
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
            ) : (
              <span className="inline-block size-7" aria-hidden />
            )}
          </td>
        ) : null}
        {columns.map((c) => {
          const text = formatCell(c, row[c]);
          return (
            <td
              key={c}
              className="max-w-[14rem] truncate px-3 py-2"
              title={text}
            >
              {text}
            </td>
          );
        })}
        {showActions ? (
          <td className="whitespace-nowrap px-3 py-2 text-right">
            {canEdit ? (
              <button
                type="button"
                className="mr-2 text-xs font-medium text-[var(--brand)] hover:underline"
                onClick={onEdit}
              >
                Editar
              </button>
            ) : null}
            {editableManual ? (
              <button
                type="button"
                className="mr-2 text-xs text-red-700 hover:underline"
                onClick={onDeleteManual}
              >
                Eliminar
              </button>
            ) : null}
            {writableResource ? (
              <button
                type="button"
                disabled={saving}
                className="text-xs text-red-700 hover:underline disabled:opacity-50"
                onClick={onSoftDelete}
              >
                Eliminar en Loyverse
              </button>
            ) : null}
          </td>
        ) : null}
      </tr>
      {resource === "productos" && open && hasRealVariants ? (
        <tr className="bg-[var(--muted)]/25">
          <td
            colSpan={
              columns.length + 1 + (showActions ? 1 : 0)
            }
            className="px-4 py-3"
          >
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Variantes e inventario
            </p>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead>
                  <tr className="text-[var(--muted-foreground)]">
                    <th className="px-2 py-1">Nombre</th>
                    <th className="px-2 py-1">SKU</th>
                    <th className="px-2 py-1">Precio</th>
                    <th className="px-2 py-1">Costo</th>
                    <th className="px-2 py-1">Inventario</th>
                  </tr>
                </thead>
                <tbody>
                  {variants.map((v) => (
                    <tr key={String(v.externalId ?? v.id)}>
                      <td className="px-2 py-1">
                        {formatCell("name", v.name)}
                      </td>
                      <td className="px-2 py-1">
                        {formatCell("sku", v.sku)}
                      </td>
                      <td className="px-2 py-1">
                        {formatCell("price", v.price)}
                      </td>
                      <td className="px-2 py-1">
                        {formatCell("cost", v.cost)}
                      </td>
                      <td className="px-2 py-1">
                        {formatInventoryLevels(v.inventory ?? [])}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
