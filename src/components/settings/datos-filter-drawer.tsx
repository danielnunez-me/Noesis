"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type TriState = "any" | "yes" | "no";

export type DatosFilters = {
  hasName: TriState;
  hasDescription: TriState;
  hasColor: TriState;
  trackStock: TriState;
  hasCategory: TriState;
  hasVariants: TriState;
  stockLevel: "any" | "with_stock" | "sin_stock" | "bajo";
  minPrice: string;
  maxPrice: string;
  hasEmail: TriState;
  hasPhone: TriState;
  isOwner: TriState;
  minVisits: string;
  minSpent: string;
  maxSpent: string;
  discountType: string;
  minDiscountPct: string;
  maxDiscountPct: string;
  minTotal: string;
  maxTotal: string;
  manualCategory: string;
};

export const EMPTY_DATOS_FILTERS: DatosFilters = {
  hasName: "any",
  hasDescription: "any",
  hasColor: "any",
  trackStock: "any",
  hasCategory: "any",
  hasVariants: "any",
  stockLevel: "any",
  minPrice: "",
  maxPrice: "",
  hasEmail: "any",
  hasPhone: "any",
  isOwner: "any",
  minVisits: "",
  minSpent: "",
  maxSpent: "",
  discountType: "",
  minDiscountPct: "",
  maxDiscountPct: "",
  minTotal: "",
  maxTotal: "",
  manualCategory: "",
};

type ResourceId =
  | "productos"
  | "categorias"
  | "clientes"
  | "empleados"
  | "proveedores"
  | "descuentos"
  | "modificadores"
  | "tipos_pago"
  | "impuestos"
  | "dispositivos_pos"
  | "tiendas"
  | "turnos"
  | "recibos"
  | "manuales";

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

function textOf(row: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = row[k];
    if (v != null && String(v).trim()) return String(v);
  }
  return "";
}

function numOf(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function matchesTri(
  value: boolean,
  state: TriState,
): boolean {
  if (state === "any") return true;
  return state === "yes" ? value : !value;
}

function productPriceRange(row: Record<string, unknown>): {
  min: number | null;
  max: number | null;
} {
  const variants = Array.isArray(row.variants) ? row.variants : [];
  const prices: number[] = [];
  for (const v of variants) {
    if (!v || typeof v !== "object") continue;
    const p = numOf((v as Record<string, unknown>).price);
    if (p != null) prices.push(p);
  }
  if (!prices.length) return { min: null, max: null };
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

function productStockTotal(row: Record<string, unknown>): number | null {
  const variants = Array.isArray(row.variants) ? row.variants : [];
  let total = 0;
  let found = false;
  for (const v of variants) {
    if (!v || typeof v !== "object") continue;
    const inv = (v as Record<string, unknown>).inventory;
    if (!Array.isArray(inv)) continue;
    for (const level of inv) {
      if (!level || typeof level !== "object") continue;
      const n = numOf((level as Record<string, unknown>).inStock);
      if (n != null) {
        total += n;
        found = true;
      }
    }
  }
  return found ? total : null;
}

export function countActiveDatosFilters(
  filters: DatosFilters,
  resource: ResourceId,
): number {
  let n = 0;
  const relevant = relevantKeys(resource);
  for (const key of relevant) {
    const empty = EMPTY_DATOS_FILTERS[key];
    if (filters[key] !== empty) n += 1;
  }
  return n;
}

function relevantKeys(resource: ResourceId): (keyof DatosFilters)[] {
  switch (resource) {
    case "productos":
      return [
        "hasName",
        "hasDescription",
        "trackStock",
        "hasCategory",
        "hasVariants",
        "stockLevel",
        "minPrice",
        "maxPrice",
      ];
    case "categorias":
      return ["hasName", "hasColor"];
    case "clientes":
      return [
        "hasName",
        "hasEmail",
        "hasPhone",
        "minVisits",
        "minSpent",
        "maxSpent",
      ];
    case "empleados":
      return ["hasName", "hasEmail", "isOwner"];
    case "proveedores":
      return ["hasName", "hasEmail", "hasPhone"];
    case "descuentos":
      return ["hasName", "discountType", "minDiscountPct", "maxDiscountPct"];
    case "recibos":
      return ["minTotal", "maxTotal"];
    case "manuales":
      return ["hasName", "hasDescription", "manualCategory"];
    case "modificadores":
    case "tipos_pago":
    case "impuestos":
    case "dispositivos_pos":
    case "tiendas":
    case "turnos":
      return ["hasName"];
    default:
      return ["hasName"];
  }
}

export function applyDatosFilters(
  rows: Record<string, unknown>[],
  filters: DatosFilters,
  resource: ResourceId,
): Record<string, unknown>[] {
  return rows.filter((row) => {
    if (!matchesTri(Boolean(textOf(row, ["name", "Nombre", "title"]).trim()), filters.hasName)) {
      return false;
    }

    if (
      !matchesTri(
        stripHtml(textOf(row, ["description", "Descripcion", "body"])).length > 0,
        filters.hasDescription,
      )
    ) {
      return false;
    }

    if (
      !matchesTri(
        Boolean(textOf(row, ["color", "Color"]).trim()),
        filters.hasColor,
      )
    ) {
      return false;
    }

    if (!matchesTri(Boolean(row.trackStock), filters.trackStock)) return false;

    if (
      !matchesTri(
        Boolean(textOf(row, ["categoryExternalId", "category"]).trim()),
        filters.hasCategory,
      )
    ) {
      return false;
    }

    const variantCount =
      typeof row.variantCount === "number"
        ? row.variantCount
        : Array.isArray(row.variants)
          ? row.variants.length
          : 0;
    if (!matchesTri(variantCount > 0, filters.hasVariants)) return false;

    if (filters.stockLevel !== "any") {
      const stock = productStockTotal(row);
      if (filters.stockLevel === "with_stock" && !(stock != null && stock > 0)) {
        return false;
      }
      if (filters.stockLevel === "sin_stock" && !(stock != null && stock <= 0)) {
        return false;
      }
      if (filters.stockLevel === "bajo" && !(stock != null && stock > 0 && stock < 5)) {
        return false;
      }
    }

    const { min: priceMin, max: priceMax } = productPriceRange(row);
    const minPrice = numOf(filters.minPrice);
    const maxPrice = numOf(filters.maxPrice);
    if (minPrice != null) {
      if (priceMax == null || priceMax < minPrice) return false;
    }
    if (maxPrice != null) {
      if (priceMin == null || priceMin > maxPrice) return false;
    }

    if (
      !matchesTri(Boolean(textOf(row, ["email"]).trim()), filters.hasEmail)
    ) {
      return false;
    }
    if (
      !matchesTri(
        Boolean(textOf(row, ["phoneNumber", "phone", "contact"]).trim()),
        filters.hasPhone,
      )
    ) {
      return false;
    }
    if (!matchesTri(Boolean(row.isOwner), filters.isOwner)) return false;

    const visits = numOf(row.totalVisits);
    const minVisits = numOf(filters.minVisits);
    if (minVisits != null && (visits == null || visits < minVisits)) return false;

    const spent = numOf(row.totalSpent);
    const minSpent = numOf(filters.minSpent);
    const maxSpent = numOf(filters.maxSpent);
    if (minSpent != null && (spent == null || spent < minSpent)) return false;
    if (maxSpent != null && (spent == null || spent > maxSpent)) return false;

    if (filters.discountType) {
      if (String(row.type ?? "") !== filters.discountType) return false;
    }
    const pct = numOf(row.discountPercent);
    const minPct = numOf(filters.minDiscountPct);
    const maxPct = numOf(filters.maxDiscountPct);
    if (minPct != null && (pct == null || pct < minPct)) return false;
    if (maxPct != null && (pct == null || pct > maxPct)) return false;

    const total = numOf(row.totalMoney);
    const minTotal = numOf(filters.minTotal);
    const maxTotal = numOf(filters.maxTotal);
    if (minTotal != null && (total == null || total < minTotal)) return false;
    if (maxTotal != null && (total == null || total > maxTotal)) return false;

    if (filters.manualCategory) {
      if (String(row.category ?? "") !== filters.manualCategory) return false;
    }

    // Only enforce keys relevant to this resource — fields left at defaults
    // for other resources are ignored via relevantKeys in the UI; unused
    // defaults stay "any"/"" so they never reject rows above.
    void resource;
    return true;
  });
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
        {title}
      </h3>
      <div className="mt-2 space-y-3">{children}</div>
    </section>
  );
}

function TriField({
  label,
  value,
  onChange,
  yesLabel = "Sí",
  noLabel = "No",
}: {
  label: string;
  value: TriState;
  onChange: (v: TriState) => void;
  yesLabel?: string;
  noLabel?: string;
}) {
  const options: { id: TriState; label: string }[] = [
    { id: "any", label: "Cualquiera" },
    { id: "yes", label: yesLabel },
    { id: "no", label: noLabel },
  ];
  return (
    <fieldset>
      <legend className="text-sm">{label}</legend>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={cn(
              "rounded-md border px-2 py-1.5 text-xs transition-colors",
              value === o.id
                ? "border-[var(--foreground)] bg-[var(--muted)]/50 text-[var(--foreground)]"
                : "border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]/30",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function NumberField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block text-sm">
      {label}
      <input
        type="number"
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block text-sm">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
      >
        {options.map((o) => (
          <option key={o.value || "any"} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DatosFilterDrawer(props: {
  open: boolean;
  resource: ResourceId;
  resourceLabel: string;
  draft: DatosFilters;
  onDraftChange: (next: DatosFilters) => void;
  onApply: () => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const { open, resource, resourceLabel, draft, onDraftChange, onApply, onClear, onClose } =
    props;
  if (!open) return null;

  function set<K extends keyof DatosFilters>(key: K, value: DatosFilters[K]) {
    onDraftChange({ ...draft, [key]: value });
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-[color-mix(in_srgb,var(--foreground)_35%,transparent)]"
        aria-label="Cerrar filtros"
        onClick={onClose}
      />
      <aside
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--background)] shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="datos-filtros-title"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div>
            <h2
              id="datos-filtros-title"
              className="font-[family-name:var(--font-display)] text-lg"
            >
              Filtros
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              {resourceLabel} · combina varios criterios
            </p>
          </div>
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-md hover:bg-[var(--muted)]"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-4">
          {(resource === "productos" ||
            resource === "categorias" ||
            resource === "clientes" ||
            resource === "empleados" ||
            resource === "proveedores" ||
            resource === "descuentos" ||
            resource === "modificadores" ||
            resource === "tipos_pago" ||
            resource === "impuestos" ||
            resource === "dispositivos_pos" ||
            resource === "tiendas" ||
            resource === "turnos" ||
            resource === "manuales") && (
            <Section title="Identidad">
              <TriField
                label="Nombre / título"
                value={draft.hasName}
                onChange={(v) => set("hasName", v)}
                yesLabel="Con nombre"
                noLabel="Sin nombre"
              />
              {(resource === "productos" ||
                resource === "manuales") && (
                <TriField
                  label="Descripción"
                  value={draft.hasDescription}
                  onChange={(v) => set("hasDescription", v)}
                  yesLabel="Con texto"
                  noLabel="Vacía"
                />
              )}
              {resource === "categorias" && (
                <TriField
                  label="Color"
                  value={draft.hasColor}
                  onChange={(v) => set("hasColor", v)}
                  yesLabel="Con color"
                  noLabel="Sin color"
                />
              )}
              {resource === "manuales" && (
                <SelectField
                  label="Categoría del registro"
                  value={draft.manualCategory}
                  onChange={(v) => set("manualCategory", v)}
                  options={[
                    { value: "", label: "Cualquiera" },
                    { value: "general", label: "General" },
                    { value: "gastos", label: "Gastos" },
                    { value: "inventario", label: "Inventario" },
                    { value: "notas", label: "Notas" },
                  ]}
                />
              )}
            </Section>
          )}

          {resource === "productos" && (
            <>
              <Section title="Catálogo">
                <TriField
                  label="Control de stock"
                  value={draft.trackStock}
                  onChange={(v) => set("trackStock", v)}
                  yesLabel="Activo"
                  noLabel="Inactivo"
                />
                <TriField
                  label="Categoría asignada"
                  value={draft.hasCategory}
                  onChange={(v) => set("hasCategory", v)}
                  yesLabel="Con categoría"
                  noLabel="Sin categoría"
                />
                <TriField
                  label="Variantes"
                  value={draft.hasVariants}
                  onChange={(v) => set("hasVariants", v)}
                  yesLabel="Con variantes"
                  noLabel="Sin variantes"
                />
              </Section>
              <Section title="Inventario y precio">
                <SelectField
                  label="Nivel de stock"
                  value={draft.stockLevel}
                  onChange={(v) =>
                    set(
                      "stockLevel",
                      v as DatosFilters["stockLevel"],
                    )
                  }
                  options={[
                    { value: "any", label: "Cualquiera" },
                    { value: "with_stock", label: "Con existencias" },
                    { value: "sin_stock", label: "Sin existencias" },
                    { value: "bajo", label: "Stock bajo (< 5)" },
                  ]}
                />
                <div className="grid grid-cols-2 gap-3">
                  <NumberField
                    label="Precio mínimo"
                    value={draft.minPrice}
                    onChange={(v) => set("minPrice", v)}
                    placeholder="0"
                  />
                  <NumberField
                    label="Precio máximo"
                    value={draft.maxPrice}
                    onChange={(v) => set("maxPrice", v)}
                    placeholder="—"
                  />
                </div>
              </Section>
            </>
          )}

          {(resource === "clientes" ||
            resource === "empleados" ||
            resource === "proveedores") && (
            <Section title="Contacto">
              <TriField
                label="Email"
                value={draft.hasEmail}
                onChange={(v) => set("hasEmail", v)}
                yesLabel="Con email"
                noLabel="Sin email"
              />
              {(resource === "clientes" || resource === "proveedores") && (
                <TriField
                  label="Teléfono"
                  value={draft.hasPhone}
                  onChange={(v) => set("hasPhone", v)}
                  yesLabel="Con teléfono"
                  noLabel="Sin teléfono"
                />
              )}
              {resource === "empleados" && (
                <TriField
                  label="Propietario"
                  value={draft.isOwner}
                  onChange={(v) => set("isOwner", v)}
                  yesLabel="Es owner"
                  noLabel="No es owner"
                />
              )}
            </Section>
          )}

          {resource === "clientes" && (
            <Section title="Actividad">
              <NumberField
                label="Visitas mínimas"
                value={draft.minVisits}
                onChange={(v) => set("minVisits", v)}
                placeholder="0"
              />
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Gasto mínimo"
                  value={draft.minSpent}
                  onChange={(v) => set("minSpent", v)}
                />
                <NumberField
                  label="Gasto máximo"
                  value={draft.maxSpent}
                  onChange={(v) => set("maxSpent", v)}
                />
              </div>
            </Section>
          )}

          {resource === "descuentos" && (
            <Section title="Descuento">
              <SelectField
                label="Tipo"
                value={draft.discountType}
                onChange={(v) => set("discountType", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  { value: "FIXED_PERCENT", label: "Porcentaje fijo" },
                  { value: "FIXED_AMOUNT", label: "Monto fijo" },
                ]}
              />
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="% mínimo"
                  value={draft.minDiscountPct}
                  onChange={(v) => set("minDiscountPct", v)}
                />
                <NumberField
                  label="% máximo"
                  value={draft.maxDiscountPct}
                  onChange={(v) => set("maxDiscountPct", v)}
                />
              </div>
            </Section>
          )}

          {resource === "recibos" && (
            <Section title="Importe">
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Total mínimo"
                  value={draft.minTotal}
                  onChange={(v) => set("minTotal", v)}
                />
                <NumberField
                  label="Total máximo"
                  value={draft.maxTotal}
                  onChange={(v) => set("maxTotal", v)}
                />
              </div>
            </Section>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 py-3">
          <Button type="button" onClick={onApply}>
            Aplicar filtros
          </Button>
          <Button type="button" variant="outline" onClick={onClear}>
            Limpiar
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </aside>
    </div>
  );
}
