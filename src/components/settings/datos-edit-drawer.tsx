"use client";

import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  fieldsForWritable,
  newLocalExternalId,
  productDraftFromRow,
  simpleDraftFromRow,
  toLoyverseInventoryPayload,
  toLoyverseItemPayload,
  toLoyversePayload,
  validateProductDraft,
  validateSimpleDraft,
  type ProductDraft,
  type SaveMode,
  type SimpleDraft,
  type VariantDraft,
} from "@/modules/datos/edit-specs";

type LookupOption = { value: string; label: string };

type Props = {
  open: boolean;
  writable: string;
  resourceLabel: string;
  row: Record<string, unknown>;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
};

function ModeToggle({
  value,
  onChange,
}: {
  value: SaveMode;
  onChange: (v: SaveMode) => void;
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium">Modo de guardado</legend>
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            {
              id: "local" as const,
              title: "Local",
              desc: "Solo Postgres (mirror)",
            },
            {
              id: "loyverse" as const,
              title: "Sincronizado con Loyverse",
              desc: "API oficial POS",
            },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChange(opt.id)}
            className={cn(
              "rounded-md border px-3 py-2 text-left transition-colors",
              value === opt.id
                ? "border-[var(--foreground)] bg-[var(--muted)]/40"
                : "border-[var(--border)] hover:bg-[var(--muted)]/20",
            )}
          >
            <div className="text-sm font-medium">{opt.title}</div>
            <div className="text-[11px] text-[var(--muted-foreground)]">
              {opt.desc}
            </div>
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function FieldInputs({
  writable,
  draft,
  setDraft,
  optionOverrides,
}: {
  writable: string;
  draft: SimpleDraft;
  setDraft: (next: SimpleDraft) => void;
  optionOverrides?: Record<string, LookupOption[]>;
}) {
  const fields = fieldsForWritable(writable).filter((f) => {
    // Product item-level SKU/price shown separately when variants exist.
    if (writable === "items") return !["sku", "barcode", "price", "cost"].includes(f.key);
    return true;
  });

  return (
    <>
      {fields.map((f) =>
        f.type === "checkbox" ? (
          <label
            key={f.key}
            className="flex items-center justify-between gap-3 rounded-md border border-[var(--border)] px-3 py-3 text-sm"
          >
            <span>{f.label}</span>
            <input
              type="checkbox"
              checked={Boolean(draft[f.key])}
              onChange={(e) =>
                setDraft({ ...draft, [f.key]: e.target.checked })
              }
            />
          </label>
        ) : f.type === "textarea" ? (
          <label key={f.key} className="block text-sm">
            {f.label}
            {f.required ? " *" : ""}
            <textarea
              value={String(draft[f.key] ?? "")}
              onChange={(e) =>
                setDraft({ ...draft, [f.key]: e.target.value })
              }
              rows={3}
              maxLength={f.maxLength}
              readOnly={f.readOnly}
              disabled={f.readOnly}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 disabled:opacity-70"
            />
            {f.hint ? (
              <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">
                {f.hint}
              </span>
            ) : null}
          </label>
        ) : f.type === "select" ? (
          <label key={f.key} className="block text-sm">
            {f.label}
            {f.required ? " *" : ""}
            <select
              value={String(draft[f.key] ?? "")}
              onChange={(e) =>
                setDraft({ ...draft, [f.key]: e.target.value })
              }
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-[var(--foreground)]"
            >
              {(optionOverrides?.[f.key] ?? f.options ?? []).map((o) => (
                <option key={o.value || "__empty"} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {f.hint ? (
              <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">
                {f.hint}
              </span>
            ) : null}
          </label>
        ) : f.type === "multiselect" ? (
          <div key={f.key} className="space-y-1.5 text-sm">
            <span className="block">
              {f.label}
              {f.required ? " *" : ""}
            </span>
            {(() => {
              const options = optionOverrides?.[f.key] ?? f.options ?? [];
              const selected = new Set(
                String(draft[f.key] ?? "")
                  .split(",")
                  .map((s) => s.trim())
                  .filter(Boolean),
              );
              const toggle = (id: string) => {
                const next = new Set(selected);
                if (next.has(id)) next.delete(id);
                else next.add(id);
                setDraft({ ...draft, [f.key]: [...next].join(",") });
              };
              if (!options.length) {
                return (
                  <p className="text-[11px] text-[var(--muted-foreground)]">
                    No hay tiendas sincronizadas. Vacío = todas.
                  </p>
                );
              }
              return (
                <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-[var(--border)] p-2">
                  {options.map((o) => (
                    <label
                      key={o.value}
                      className="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-[var(--muted)]/30"
                    >
                      <input
                        type="checkbox"
                        checked={selected.has(o.value)}
                        onChange={() => toggle(o.value)}
                      />
                      <span className="truncate">{o.label}</span>
                    </label>
                  ))}
                </div>
              );
            })()}
            {f.hint ? (
              <span className="block text-[11px] text-[var(--muted-foreground)]">
                {f.hint}
              </span>
            ) : null}
          </div>
        ) : (
          <label key={f.key} className="block text-sm">
            {f.label}
            {f.required ? " *" : ""}
            <input
              type={f.type === "number" ? "number" : "text"}
              value={String(draft[f.key] ?? "")}
              onChange={(e) =>
                setDraft({ ...draft, [f.key]: e.target.value })
              }
              maxLength={f.maxLength}
              readOnly={f.readOnly}
              disabled={f.readOnly}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 disabled:opacity-70"
            />
            {f.hint ? (
              <span className="mt-1 block text-[11px] text-[var(--muted-foreground)]">
                {f.hint}
              </span>
            ) : null}
          </label>
        ),
      )}
    </>
  );
}

function withCurrentOption(
  options: LookupOption[],
  currentValue: string,
  fallbackLabel?: string,
): LookupOption[] {
  const value = currentValue.trim();
  if (!value) return options;
  if (options.some((o) => o.value === value)) return options;
  return [
    {
      value,
      label: fallbackLabel?.trim() || `ID desconocido (${value.slice(0, 8)}…)`,
    },
    ...options,
  ];
}

function VariantEditor({
  variants,
  onChange,
  soleSimple,
  productSku,
  productBarcode,
  productPrice,
  productCost,
  onSoleChange,
}: {
  variants: VariantDraft[];
  onChange: (next: VariantDraft[]) => void;
  soleSimple: boolean;
  productSku: string;
  productBarcode: string;
  productPrice: string;
  productCost: string;
  onSoleChange: (patch: Partial<{
    sku: string;
    barcode: string;
    price: string;
    cost: string;
  }>) => void;
}) {
  if (soleSimple) {
    return (
      <section className="space-y-3">
        <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
          Precio, costo e inventario
        </h3>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-sm">
            SKU
            <input
              value={productSku}
              onChange={(e) => onSoleChange({ sku: e.target.value })}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
            />
          </label>
          <label className="block text-sm">
            Código de barras
            <input
              value={productBarcode}
              onChange={(e) => onSoleChange({ barcode: e.target.value })}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
            />
          </label>
          <label className="block text-sm">
            Precio
            <input
              type="number"
              value={productPrice}
              onChange={(e) => onSoleChange({ price: e.target.value })}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
            />
          </label>
          <label className="block text-sm">
            Costo
            <input
              type="number"
              value={productCost}
              onChange={(e) => onSoleChange({ cost: e.target.value })}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
            />
          </label>
        </div>
        {variants[0]?.inventory?.length ? (
          <div className="space-y-2">
            <p className="text-xs text-[var(--muted-foreground)]">
              Inventario por tienda
            </p>
            {variants[0].inventory.map((inv, idx) => (
              <label
                key={`${inv.storeExternalId}-${idx}`}
                className="block text-sm"
              >
                {inv.storeName || inv.storeExternalId}
                <input
                  type="number"
                  value={inv.inStock}
                  onChange={(e) => {
                    const next = [...variants];
                    const invs = [...(next[0]?.inventory ?? [])];
                    invs[idx] = { ...invs[idx]!, inStock: e.target.value };
                    next[0] = { ...next[0]!, inventory: invs };
                    onChange(next);
                  }}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                />
              </label>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[var(--muted-foreground)]">
            Sin filas de inventario en mirror para este producto.
          </p>
        )}
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
        Variantes ({variants.length})
      </h3>
      {variants.map((v, vi) => (
        <div
          key={v.externalId || vi}
          className="space-y-2 rounded-md border border-[var(--border)] p-3"
        >
          <p className="text-sm font-medium">
            {v.name || v.sku || `Variante ${vi + 1}`}
          </p>
          <div className="grid grid-cols-2 gap-2">
            <label className="block text-xs">
              Nombre
              <input
                value={v.name}
                onChange={(e) => {
                  const next = [...variants];
                  next[vi] = { ...v, name: e.target.value };
                  onChange(next);
                }}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm"
              />
            </label>
            <label className="block text-xs">
              SKU
              <input
                value={v.sku}
                onChange={(e) => {
                  const next = [...variants];
                  next[vi] = { ...v, sku: e.target.value };
                  onChange(next);
                }}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm"
              />
            </label>
            <label className="block text-xs">
              Precio
              <input
                type="number"
                value={v.price}
                onChange={(e) => {
                  const next = [...variants];
                  next[vi] = { ...v, price: e.target.value };
                  onChange(next);
                }}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm"
              />
            </label>
            <label className="block text-xs">
              Costo
              <input
                type="number"
                value={v.cost}
                onChange={(e) => {
                  const next = [...variants];
                  next[vi] = { ...v, cost: e.target.value };
                  onChange(next);
                }}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm"
              />
            </label>
            <label className="block text-xs">
              Opción 1
              <input
                value={v.option1Value}
                onChange={(e) => {
                  const next = [...variants];
                  next[vi] = { ...v, option1Value: e.target.value };
                  onChange(next);
                }}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm"
              />
            </label>
            <label className="block text-xs">
              Código de barras
              <input
                value={v.barcode}
                onChange={(e) => {
                  const next = [...variants];
                  next[vi] = { ...v, barcode: e.target.value };
                  onChange(next);
                }}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-2 py-1.5 text-sm"
              />
            </label>
          </div>
          {v.inventory.length ? (
            <div className="space-y-1.5 pt-1">
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Inventario
              </p>
              {v.inventory.map((inv, ii) => (
                <label
                  key={`${v.externalId}-${inv.storeExternalId}-${ii}`}
                  className="flex items-center gap-2 text-xs"
                >
                  <span className="min-w-0 flex-1 truncate">
                    {inv.storeName || inv.storeExternalId}
                  </span>
                  <input
                    type="number"
                    value={inv.inStock}
                    onChange={(e) => {
                      const next = [...variants];
                      const invs = [...v.inventory];
                      invs[ii] = { ...inv, inStock: e.target.value };
                      next[vi] = { ...v, inventory: invs };
                      onChange(next);
                    }}
                    className="w-24 rounded-md border border-[var(--border)] bg-transparent px-2 py-1"
                  />
                </label>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </section>
  );
}

export function DatosEditDrawer(props: Props) {
  const { open, writable, resourceLabel, row, onClose, onSaved, onError } =
    props;
  const isProduct = writable === "items";

  const [saveMode, setSaveMode] = useState<SaveMode>("local");
  const [productDraft, setProductDraft] = useState<ProductDraft | null>(null);
  const [simpleDraft, setSimpleDraft] = useState<SimpleDraft | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [validationErrors, setValidationErrors] = useState<string[]>([]);
  const [categoryOptions, setCategoryOptions] = useState<LookupOption[]>([]);
  const [storeOptions, setStoreOptions] = useState<LookupOption[]>([]);

  const isCreate = Boolean(row.__isNew) || !String(row.externalId ?? "").trim();

  useEffect(() => {
    if (!open) return;
    if (isProduct) {
      const draft = productDraftFromRow(row);
      if (!draft.variants.length) {
        draft.variants = [
          {
            externalId: "",
            name: "",
            sku: "",
            barcode: "",
            price: "",
            cost: "",
            option1Value: "",
            option2Value: "",
            option3Value: "",
            inventory: [],
          },
        ];
      }
      setProductDraft(draft);
      setSimpleDraft(null);
    } else {
      setSimpleDraft(simpleDraftFromRow(writable, row));
      setProductDraft(null);
    }
    setSaveMode("local");
    setValidationErrors([]);
    setConfirmOpen(false);
  }, [open, row, isProduct, writable]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;

    async function loadLookups() {
      const needsCategories = writable === "items";
      const needsStores =
        writable === "pos_devices" || writable === "discounts";
      if (!needsCategories && !needsStores) return;

      try {
        if (needsCategories) {
          const res = await fetch(
            "/api/settings/datos?resource=categorias&limit=1000",
          );
          const data = (await res.json()) as {
            rows?: Array<{ externalId?: string; name?: string | null }>;
          };
          if (cancelled) return;
          const opts: LookupOption[] = [
            { value: "", label: "Sin categoría" },
            ...(data.rows ?? [])
              .filter((r) => r.externalId)
              .map((r) => ({
                value: String(r.externalId),
                label: String(r.name ?? r.externalId),
              }))
              .sort((a, b) =>
                a.label.localeCompare(b.label, "es", { sensitivity: "base" }),
              ),
          ];
          setCategoryOptions(opts);
        }
        if (needsStores) {
          const res = await fetch(
            "/api/settings/datos?resource=tiendas&limit=1000",
          );
          const data = (await res.json()) as {
            rows?: Array<{
              externalRef?: string | null;
              name?: string | null;
            }>;
          };
          if (cancelled) return;
          const storeList = (data.rows ?? [])
            .filter((r) => r.externalRef)
            .map((r) => ({
              value: String(r.externalRef),
              label: String(r.name ?? r.externalRef),
            }))
            .sort((a, b) =>
              a.label.localeCompare(b.label, "es", { sensitivity: "base" }),
            );
          // POS device: optional single store. Discounts: multi, empty = all.
          const opts: LookupOption[] =
            writable === "discounts"
              ? storeList
              : [{ value: "", label: "Sin tienda" }, ...storeList];
          setStoreOptions(opts);
        }
      } catch {
        if (!cancelled) {
          if (needsCategories) {
            setCategoryOptions([{ value: "", label: "Sin categoría" }]);
          }
          if (needsStores) {
            setStoreOptions([{ value: "", label: "Sin tienda" }]);
          }
        }
      }
    }

    void loadLookups();
    return () => {
      cancelled = true;
    };
  }, [open, writable]);

  if (!open) return null;

  const soleSimple =
    isProduct &&
    Boolean(productDraft) &&
    productDraft!.variants.length <= 1 &&
    !productDraft!.variants.some(
      (v) =>
        v.option1Value.trim() ||
        v.option2Value.trim() ||
        v.option3Value.trim(),
    );

  function runValidation(): string[] {
    if (isProduct && productDraft) return validateProductDraft(productDraft);
    if (simpleDraft) return validateSimpleDraft(writable, simpleDraft);
    return ["Sin datos para guardar."];
  }

  function requestSave(e: FormEvent) {
    e.preventDefault();
    const errs = runValidation();
    setValidationErrors(errs);
    if (errs.length) return;
    if (saveMode === "loyverse") {
      setConfirmOpen(true);
      return;
    }
    void doSave("local");
  }

  async function doSave(mode: SaveMode) {
    setSaving(true);
    setConfirmOpen(false);
    try {
      if (mode === "local") {
        if (isProduct && productDraft) {
          const itemExt =
            productDraft.externalId.trim() || newLocalExternalId("item");
          // Sync sole-default sku/price onto the single variant for inventory FK.
          const variants = productDraft.variants.map((v, i) => {
            const withSole =
              soleSimple && i === 0
                ? {
                    ...v,
                    sku: productDraft.sku,
                    barcode: productDraft.barcode,
                    price: productDraft.price,
                    cost: productDraft.cost,
                  }
                : v;
            return {
              ...withSole,
              externalId:
                withSole.externalId.trim() || newLocalExternalId("var"),
            };
          });
          const inventory = variants.flatMap((v) =>
            v.inventory.map((inv) => ({
              variantExternalId: v.externalId,
              storeExternalId: inv.storeExternalId,
              inStock:
                inv.inStock.trim() === ""
                  ? null
                  : Number(inv.inStock),
            })),
          );
          const res = await fetch("/api/settings/datos/mirror", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              resource: "items",
              externalId: itemExt,
              patch: {
                name: productDraft.name,
                description: productDraft.description,
                categoryExternalId: productDraft.categoryExternalId,
                trackStock: productDraft.trackStock,
                sku: productDraft.sku,
                barcode: productDraft.barcode,
                price: productDraft.price,
                cost: productDraft.cost,
                option1Name: productDraft.option1Name,
                option2Name: productDraft.option2Name,
                option3Name: productDraft.option3Name,
              },
              variants,
              inventory,
            }),
          });
          const data = (await res.json()) as { error?: string };
          if (!res.ok) throw new Error(data.error ?? "No se pudo guardar local");
          onSaved(
            isCreate
              ? "Registro creado en Postgres (local)."
              : "Cambios guardados en Postgres (local).",
          );
          onClose();
          return;
        }

        if (simpleDraft) {
          const ext =
            String(simpleDraft.externalId ?? "").trim() ||
            newLocalExternalId(writable.slice(0, 8) || "row");
          const res = await fetch("/api/settings/datos/mirror", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              resource: writable,
              externalId: ext,
              patch: { ...simpleDraft, externalId: ext },
            }),
          });
          const data = (await res.json()) as { error?: string };
          if (!res.ok) throw new Error(data.error ?? "No se pudo guardar local");
          onSaved(
            isCreate
              ? "Registro creado en Postgres (local)."
              : "Cambios guardados en Postgres (local).",
          );
          onClose();
          return;
        }
      }

      // Loyverse mode — official endpoints only.
      if (isProduct && productDraft) {
        const draftForRemote: ProductDraft = {
          ...productDraft,
          variants: productDraft.variants.map((v, i) =>
            soleSimple && i === 0
              ? {
                  ...v,
                  sku: productDraft.sku,
                  barcode: productDraft.barcode,
                  price: productDraft.price,
                  cost: productDraft.cost,
                }
              : v,
          ),
        };
        const itemPayload = toLoyverseItemPayload(draftForRemote);
        const itemRes = await fetch("/api/integrations/loyverse/write", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "upsert",
            resource: "items",
            payload: itemPayload,
          }),
        });
        const itemData = (await itemRes.json()) as {
          error?: string;
          ok?: boolean;
        };
        if (!itemRes.ok || itemData.ok === false) {
          throw new Error(itemData.error ?? "Fallo al guardar ítem en Loyverse");
        }

        const invPayload = toLoyverseInventoryPayload(draftForRemote);
        if (invPayload.inventory_levels.length) {
          const invRes = await fetch("/api/integrations/loyverse/write", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "upsert",
              resource: "inventory",
              payload: invPayload,
            }),
          });
          const invData = (await invRes.json()) as {
            error?: string;
            ok?: boolean;
          };
          if (!invRes.ok || invData.ok === false) {
            throw new Error(
              invData.error ?? "Ítem OK, pero falló inventario en Loyverse",
            );
          }
        }

        onSaved(
          "Cambios enviados a Loyverse (items + inventario oficiales) y mirror actualizado.",
        );
        onClose();
        return;
      }

      if (simpleDraft) {
        const payload = toLoyversePayload(writable, simpleDraft);
        const res = await fetch("/api/integrations/loyverse/write", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "upsert",
            resource: writable,
            payload,
          }),
        });
        const data = (await res.json()) as { error?: string; ok?: boolean };
        if (!res.ok || data.ok === false) {
          throw new Error(data.error ?? "No se pudo guardar en Loyverse");
        }
        onSaved("Cambios enviados a Loyverse (API oficial) y mirror actualizado.");
        onClose();
      }
    } catch (err) {
      onError(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-black/45"
        aria-label="Cerrar panel"
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--background)] shadow-xl">
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-lg">
              {isCreate ? `Nuevo · ${resourceLabel}` : `Editar ${resourceLabel}`}
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              Campos editables · Local o Loyverse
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

        <form
          onSubmit={requestSave}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4">
            <ModeToggle value={saveMode} onChange={setSaveMode} />

            {saveMode === "loyverse" ? (
              <p className="rounded-md border border-[var(--border)] bg-[var(--muted)]/25 px-3 py-2 text-xs text-[var(--muted-foreground)]">
                Escribirá en el POS vía endpoints oficiales de Loyverse (
                <code>{writable}</code>
                {isProduct ? " + inventory" : ""}). Requiere scopes WRITE /
                PAT. No inventamos APIs.
              </p>
            ) : (
              <p className="rounded-md border border-[var(--border)] bg-[var(--muted)]/25 px-3 py-2 text-xs text-[var(--muted-foreground)]">
                Solo actualiza el mirror en Postgres. Loyverse no cambia hasta
                que uses «Sincronizado con Loyverse».
              </p>
            )}

            {validationErrors.length ? (
              <ul className="list-disc space-y-1 rounded-md border border-red-500/40 bg-red-500/5 px-4 py-2 text-xs text-red-700 dark:text-red-300">
                {validationErrors.map((err) => (
                  <li key={err}>{err}</li>
                ))}
              </ul>
            ) : null}

            {isProduct && productDraft ? (
              <>
                <FieldInputs
                  writable="items"
                  draft={{
                    externalId: productDraft.externalId,
                    name: productDraft.name,
                    description: productDraft.description,
                    categoryExternalId: productDraft.categoryExternalId,
                    trackStock: productDraft.trackStock,
                    option1Name: productDraft.option1Name,
                    option2Name: productDraft.option2Name,
                    option3Name: productDraft.option3Name,
                  }}
                  setDraft={(d) =>
                    setProductDraft({
                      ...productDraft,
                      name: String(d.name ?? ""),
                      description: String(d.description ?? ""),
                      categoryExternalId: String(d.categoryExternalId ?? ""),
                      trackStock: Boolean(d.trackStock),
                      option1Name: String(d.option1Name ?? ""),
                      option2Name: String(d.option2Name ?? ""),
                      option3Name: String(d.option3Name ?? ""),
                    })
                  }
                  optionOverrides={{
                    categoryExternalId: withCurrentOption(
                      categoryOptions,
                      productDraft.categoryExternalId,
                      String(row.category ?? ""),
                    ),
                  }}
                />
                <VariantEditor
                  variants={productDraft.variants}
                  onChange={(variants) =>
                    setProductDraft({ ...productDraft, variants })
                  }
                  soleSimple={Boolean(soleSimple)}
                  productSku={productDraft.sku}
                  productBarcode={productDraft.barcode}
                  productPrice={productDraft.price}
                  productCost={productDraft.cost}
                  onSoleChange={(patch) =>
                    setProductDraft({ ...productDraft, ...patch })
                  }
                />
              </>
            ) : simpleDraft ? (
              <FieldInputs
                writable={writable}
                draft={simpleDraft}
                setDraft={setSimpleDraft}
                optionOverrides={
                  writable === "pos_devices"
                    ? {
                        storeExternalId: withCurrentOption(
                          storeOptions,
                          String(simpleDraft.storeExternalId ?? ""),
                        ),
                      }
                    : writable === "discounts"
                      ? {
                          type: withCurrentOption(
                            fieldsForWritable("discounts").find(
                              (f) => f.key === "type",
                            )?.options ?? [],
                            String(simpleDraft.type ?? ""),
                          ),
                          storeExternalIds: storeOptions,
                        }
                      : undefined
                }
              />
            ) : null}
          </div>

          <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 py-3">
            <Button type="submit" disabled={saving}>
              {saving
                ? "Guardando…"
                : saveMode === "loyverse"
                  ? "Continuar…"
                  : "Guardar local"}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
          </div>
        </form>
      </aside>

      {confirmOpen ? (
        <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
          <button
            type="button"
            className="absolute inset-0 bg-[color-mix(in_srgb,var(--foreground)_45%,transparent)]"
            aria-label="Cerrar confirmación"
            onClick={() => setConfirmOpen(false)}
          />
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="loyverse-confirm-title"
            className="relative z-10 w-full max-w-sm rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 shadow-xl"
          >
            <h3
              id="loyverse-confirm-title"
              className="font-[family-name:var(--font-display)] text-lg"
            >
              Confirmar escritura en Loyverse
            </h3>
            <p className="mt-2 text-sm text-[var(--muted-foreground)]">
              Esto actualizará datos en vivo en tu POS Loyverse (
              <strong>{resourceLabel}</strong>
              {isProduct ? ", incluyendo variantes e inventario si aplica" : ""}
              ) usando solo la API oficial. ¿Continuar?
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                type="button"
                disabled={saving}
                onClick={() => void doSave("loyverse")}
              >
                {saving ? "Enviando…" : "Sí, sincronizar"}
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => setConfirmOpen(false)}
              >
                Cancelar
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
