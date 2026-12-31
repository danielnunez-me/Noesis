"use client";

import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ymdCaracas } from "@/components/settings/datos-filter-drawer";
import { cn } from "@/lib/utils";
import { EXPENSE_CATEGORIES } from "@/modules/datos/expense-categories";
import {
  EXPENSE_SOURCE_LABELS,
  MAX_CONCEPT_LENGTH,
  MAX_IMPORT_ITEMS,
  addDays,
  normalizeText,
  rangeError,
  type ExpenseCandidate,
  type ExpenseSourceKind,
} from "@/modules/datos/expense-extraction";
import { noteSignature } from "@/modules/datos/expense-skips";
import type { ExtractionPreview, ImportResult } from "@/modules/datos/expense-extraction-store";

const ENDPOINT = "/api/settings/datos/gastos/extraer";
const PAGE = 100;

type Edit = { checked: boolean; concept: string; category: string };
type Range = { from: string; to: string };

const money = (n: number) => n.toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDay = (d: string) => d.split("-").reverse().join("/");
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function monthStart(day: string, offset = 0): string {
  const [y, m] = day.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + offset, 1)).toISOString().slice(0, 10);
}

function presets(today: string): (Range & { id: string; label: string })[] {
  const year = Number(today.slice(0, 4));
  return [
    { id: "mes", label: "Este mes", from: monthStart(today), to: today },
    { id: "anterior", label: "Mes anterior", from: monthStart(today, -1), to: addDays(monthStart(today), -1) },
    { id: "trimestre", label: "Últimos 3 meses", from: monthStart(today, -2), to: today },
    { id: "ano", label: "Este año", from: `${year}-01-01`, to: today },
    { id: "ano-anterior", label: "Año anterior", from: `${year - 1}-01-01`, to: `${year - 1}-12-31` },
  ];
}

const FIELD = "h-9 min-w-0 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm";
const GRID = "lg:grid lg:grid-cols-[1.5rem_7.5rem_5.5rem_8rem_minmax(0,1.2fr)_minmax(0,1.2fr)_9rem_6.5rem] lg:items-start lg:gap-3";

const Row = memo(function Row({
  row,
  edit,
  disabled,
  onChange,
}: {
  row: ExpenseCandidate;
  edit: Edit;
  disabled: boolean;
  onChange: (key: string, patch: Partial<Edit>) => void;
}) {
  const label = row.original || row.concept;
  const invalid = edit.checked && !edit.concept.trim();
  return (
    <li
      data-testid="extract-row"
      className={cn("relative space-y-2 py-3 pl-12 pr-4 lg:space-y-0 lg:pl-4", GRID, edit.checked && "bg-[color-mix(in_srgb,var(--muted)_45%,transparent)]")}
    >
      <input
        type="checkbox"
        className="absolute left-4 top-3.5 size-5 accent-[var(--primary)] lg:static lg:mt-2 lg:size-4"
        checked={edit.checked}
        disabled={disabled}
        aria-label={`Seleccionar ${label}`}
        onChange={(e) => onChange(row.key, { checked: e.target.checked })}
      />
      <div className="flex items-start justify-between gap-3 lg:contents">
        <div className="min-w-0 text-xs text-[var(--muted-foreground)] lg:contents lg:text-sm">
          <div className="inline lg:block lg:pt-1.5 lg:text-[var(--foreground)]">
            <span className="font-medium text-[var(--foreground)] lg:font-normal">{EXPENSE_SOURCE_LABELS[row.sourceKind]}</span>
            {row.reference ? <span className="ml-1 text-xs text-[var(--muted-foreground)] lg:ml-0 lg:block">{row.reference}</span> : null}
          </div>
          <span className="lg:hidden"> · </span>
          <div className="inline tabular-nums lg:block lg:pt-1.5">{fmtDay(row.day)}</div>
          <div className="break-words lg:pt-1.5">{row.party ?? "—"}</div>
        </div>
        <div className="shrink-0 font-medium tabular-nums lg:order-last lg:pt-1.5 lg:text-right">{money(row.amount)}</div>
      </div>
      <div className="min-w-0 text-sm lg:pt-1.5">
        <p className="break-words">{row.original || <span className="italic text-[var(--muted-foreground)]">Sin nota</span>}</p>
        <p
          className={cn(
            "mt-0.5 break-words text-xs",
            row.suggested
              ? "text-emerald-700 dark:text-emerald-400"
              : row.learned
                ? "text-amber-700 dark:text-amber-400"
                : "text-[var(--muted-foreground)]",
          )}
        >
          {row.suggested ? "Sugerido · " : "Omitido · "}
          {row.reason}
        </p>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_8.5rem] gap-2 lg:contents">
        <input
          value={edit.concept}
          maxLength={MAX_CONCEPT_LENGTH}
          disabled={disabled}
          aria-label={`Concepto de ${label}`}
          aria-invalid={invalid}
          placeholder="Concepto"
          onChange={(e) => onChange(row.key, { concept: e.target.value })}
          className={cn(FIELD, "w-full", invalid && "border-red-500")}
        />
        <select
          value={edit.category}
          disabled={disabled}
          aria-label={`Categoría de ${label}`}
          onChange={(e) => onChange(row.key, { category: e.target.value })}
          className={cn(FIELD, "w-full")}
        >
          {EXPENSE_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>
    </li>
  );
});

export function importMessage(r: ImportResult): string {
  const parts = [
    r.created
      ? `${plural(r.created, "gasto agregado", "gastos agregados")} a Movimientos con su fecha original (Solo Local).`
      : "No se agregó ningún gasto.",
  ];
  if (r.skipped) parts.push(`${plural(r.skipped, "ya estaba importado", "ya estaban importados")}.`);
  if (r.missing) parts.push(`${plural(r.missing, "registro ya no está disponible", "registros ya no están disponibles")} en el origen.`);
  if (r.learned) {
    parts.push(
      r.learned === 1
        ? "Se recordó 1 tipo de gasto omitido: los parecidos empezarán desmarcados."
        : `Se recordaron ${r.learned} tipos de gastos omitidos: los parecidos empezarán desmarcados.`,
    );
  }
  if (r.forgotten) {
    parts.push(
      r.forgotten === 1
        ? "1 tipo de gasto que omitías volverá a sugerirse."
        : `${r.forgotten} tipos de gastos que omitías volverán a sugerirse.`,
    );
  }
  return parts.join(" ");
}

/** Preview of possible expenses found in shifts and purchase orders. */
export function DatosExtractExpenses({
  initialFrom,
  initialTo,
  onClose,
  onImported,
}: {
  initialFrom: string;
  initialTo: string;
  onClose: () => void;
  onImported: (result: ImportResult) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const today = useMemo(() => ymdCaracas(), []);
  const options = useMemo(() => presets(today), [today]);
  const [range, setRange] = useState<Range>(() => {
    const to = initialTo > today && initialFrom <= today ? today : initialTo;
    return rangeError(initialFrom, to) ? { from: options[0].from, to: today } : { from: initialFrom, to };
  });
  const [data, setData] = useState<ExtractionPreview | null>(null);
  const [edits, setEdits] = useState<Record<string, Edit>>({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const [source, setSource] = useState<"" | ExpenseSourceKind>("");
  const [kind, setKind] = useState<"" | "yes" | "no">("");
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(PAGE);

  useEffect(() => {
    const el = dialog.current;
    if (el && !el.open) el.showModal();
  }, []);

  const invalidRange = rangeError(range.from, range.to);

  useEffect(() => {
    setData(null);
    setError(null);
    if (rangeError(range.from, range.to)) {
      setLoading(false);
      return;
    }
    const ctrl = new AbortController();
    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${ENDPOINT}?${new URLSearchParams(range)}`, { signal: ctrl.signal });
        const body = (await res.json().catch(() => ({}))) as ExtractionPreview & { error?: string };
        if (!res.ok) throw new Error(body.error ?? "No se pudieron buscar los gastos.");
        // Keep what the user already changed when the range moves.
        setEdits((prev) => {
          const next = { ...prev };
          for (const c of body.candidates) next[c.key] ??= { checked: c.suggested, concept: c.concept, category: c.category };
          return next;
        });
        setData(body);
        setLimit(PAGE);
        setLoading(false);
      } catch (err) {
        if (ctrl.signal.aborted) return;
        setError(err instanceof TypeError ? "Error de red al buscar los gastos." : (err as Error).message);
        setLoading(false);
      }
    }, 200);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [range, reload]);

  const onChange = useCallback((key: string, patch: Partial<Edit>) => {
    setEdits((prev) => ({ ...prev, [key]: { ...prev[key], ...patch } }));
  }, []);

  const all = useMemo(() => data?.candidates ?? [], [data]);
  const index = useMemo(
    () => new Map(all.map((c) => [c.key, normalizeText(`${c.original} ${c.party ?? ""} ${c.reference ?? ""} ${c.reason}`)])),
    [all],
  );
  const visible = useMemo(() => {
    const q = normalizeText(query);
    return all.filter(
      (c) =>
        (!source || c.sourceKind === source) &&
        (!kind || c.suggested === (kind === "yes")) &&
        (!q || index.get(c.key)!.includes(q)),
    );
  }, [all, index, source, kind, query]);

  const selected = all.filter((c) => edits[c.key]?.checked);
  const total = selected.reduce((s, c) => s + Math.round(c.amount * 100), 0) / 100;
  const visibleKeys = new Set(visible.map((c) => c.key));
  const hidden = selected.filter((c) => !visibleKeys.has(c.key)).length;
  const missingConcept = selected.some((c) => !edits[c.key].concept.trim());
  const tooMany = selected.length > MAX_IMPORT_ITEMS;
  const suggested = all.filter((c) => c.suggested).length;
  const learned = all.filter((c) => c.learned).length;
  const shown = visible.slice(0, limit);
  // Learn only from suggestions on screen that the user left unchecked.
  const accepted = new Set(selected.map((c) => noteSignature(c.original)));
  const leftOut = shown.filter((c) => {
    if (!c.suggested || c.possibleDuplicate || edits[c.key]?.checked) return false;
    const signature = noteSignature(c.original);
    return signature !== "" && !accepted.has(signature);
  });
  const skipOnly = !selected.length && leftOut.length > 0;
  const preset = options.find((o) => o.from === range.from && o.to === range.to)?.id ?? "";

  function setAll(checked: boolean) {
    setEdits((prev) => {
      const next = { ...prev };
      for (const c of visible) next[c.key] = { ...prev[c.key], checked };
      return next;
    });
  }

  async function confirm() {
    if (!data || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch(ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          from: data.from,
          to: data.to,
          items: selected.map((c) => ({ key: c.key, concept: edits[c.key].concept.trim(), category: edits[c.key].category })),
          skipped: leftOut.slice(0, MAX_IMPORT_ITEMS).map((c) => c.key),
        }),
      });
      const body = (await res.json().catch(() => ({}))) as ImportResult & { error?: string };
      if (!res.ok) throw new Error(body.error ?? "No se pudieron agregar los gastos.");
      onImported(body);
    } catch (err) {
      setError(err instanceof TypeError ? "Error de red al agregar los gastos." : (err as Error).message);
      setSaving(false);
    }
  }

  const close = () => {
    if (!saving) onClose();
  };

  return (
    <dialog
      ref={dialog}
      aria-labelledby="extract-title"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      className="m-auto h-dvh max-h-none w-full max-w-none bg-[var(--background)] p-0 text-[var(--foreground)] shadow-xl backdrop:bg-black/45 open:flex open:flex-col sm:h-[min(90dvh,56rem)] sm:w-[calc(100%-3rem)] sm:max-w-7xl sm:rounded-lg sm:border sm:border-[var(--border)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-[var(--border)] px-4 py-3">
        <div>
          <h2 id="extract-title" className="font-[family-name:var(--font-display)] text-lg">
            Extraer gastos
          </h2>
          <p className="text-xs text-[var(--muted-foreground)]">
            Salidas de caja de Turnos y compras varias de Órdenes de compra · Solo Local, nunca se escribe en Loyverse
          </p>
        </div>
        <button
          type="button"
          className="inline-flex size-8 shrink-0 items-center justify-center rounded-md hover:bg-[var(--muted)]"
          onClick={close}
          aria-label="Cerrar"
        >
          <X className="size-4" aria-hidden />
        </button>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="space-y-3 border-b border-[var(--border)] px-4 py-3">
          <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
            <label className="col-span-2 text-xs text-[var(--muted-foreground)]">
              Período
              <select
                className={cn(FIELD, "mt-1 block w-full text-[var(--foreground)]")}
                value={preset}
                disabled={saving}
                onChange={(e) => {
                  const o = options.find((x) => x.id === e.target.value);
                  if (o) setRange({ from: o.from, to: o.to });
                }}
              >
                {options.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.label}
                  </option>
                ))}
                {preset ? null : <option value="">Personalizado</option>}
              </select>
            </label>
            <label className="text-xs text-[var(--muted-foreground)]">
              Desde
              <input
                type="date"
                className={cn(FIELD, "mt-1 block w-full text-[var(--foreground)]")}
                value={range.from}
                max={range.to || undefined}
                disabled={saving}
                onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
              />
            </label>
            <label className="text-xs text-[var(--muted-foreground)]">
              Hasta
              <input
                type="date"
                className={cn(FIELD, "mt-1 block w-full text-[var(--foreground)]")}
                value={range.to}
                min={range.from || undefined}
                disabled={saving}
                onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
              />
            </label>
            <label className="text-xs text-[var(--muted-foreground)]">
              Origen
              <select
                className={cn(FIELD, "mt-1 block w-full text-[var(--foreground)]")}
                value={source}
                onChange={(e) => {
                  setSource(e.target.value as typeof source);
                  setLimit(PAGE);
                }}
              >
                <option value="">Todos</option>
                <option value="turno">Turnos</option>
                <option value="orden_compra">Órdenes de compra</option>
              </select>
            </label>
            <label className="text-xs text-[var(--muted-foreground)]">
              Mostrar
              <select
                className={cn(FIELD, "mt-1 block w-full text-[var(--foreground)]")}
                value={kind}
                onChange={(e) => {
                  setKind(e.target.value as typeof kind);
                  setLimit(PAGE);
                }}
              >
                <option value="">Todos</option>
                <option value="yes">Sugeridos</option>
                <option value="no">Omitidos</option>
              </select>
            </label>
            <label className="relative col-span-2 sm:min-w-40 sm:flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]" aria-hidden />
              <input
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setLimit(PAGE);
                }}
                placeholder="Buscar nota, proveedor o cajero…"
                aria-label="Buscar en los gastos encontrados"
                className={cn(FIELD, "w-full pl-8")}
              />
            </label>
          </div>

          {data ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm" data-testid="extract-summary">
                {plural(all.length, "registro encontrado", "registros encontrados")} · {plural(suggested, "sugerido", "sugeridos")}
                {learned ? ` · ${plural(learned, "omitido", "omitidos")} por tus decisiones anteriores` : ""}
                {visible.length !== all.length ? ` · ${visible.length} con estos filtros` : ""}
                {data.imported ? (
                  <span className="text-[var(--muted-foreground)]">
                    {" "}
                    · {plural(data.imported, "ya importado", "ya importados")}
                    {data.importedDeleted ? ` (${plural(data.importedDeleted, "eliminado", "eliminados")} después)` : ""}
                  </span>
                ) : null}
              </p>
              {visible.length ? (
                <div className="flex gap-2">
                  <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => setAll(true)}>
                    Seleccionar todos
                  </Button>
                  <Button type="button" variant="outline" size="sm" disabled={saving} onClick={() => setAll(false)}>
                    Desmarcar todos
                  </Button>
                </div>
              ) : null}
            </div>
          ) : null}
          {learned ? (
            <p className="text-xs text-[var(--muted-foreground)]">
              Si agregas un gasto omitido por tus decisiones anteriores, los parecidos volverán a sugerirse.
            </p>
          ) : null}
        </div>

        {invalidRange ? (
          <p role="alert" className="p-4 text-sm text-red-700 dark:text-red-400">
            {invalidRange}
          </p>
        ) : loading ? (
          <p className="p-4 text-sm text-[var(--muted-foreground)]">Buscando gastos…</p>
        ) : !data ? (
          <div className="space-y-3 p-4">
            <p role="alert" className="text-sm text-red-700 dark:text-red-400">
              {error}
            </p>
            <Button type="button" variant="outline" size="sm" onClick={() => setReload((n) => n + 1)}>
              Reintentar
            </Button>
          </div>
        ) : !visible.length ? (
          <p className="p-4 text-sm text-[var(--muted-foreground)]">
            {all.length
              ? "Ningún registro coincide con los filtros."
              : data.imported
                ? "Todos los registros de este período ya fueron importados."
                : "No hay salidas de caja ni compras varias en este período. Prueba con un rango más amplio."}
          </p>
        ) : (
          <>
            <div
              aria-hidden
              className={cn(
                "sticky top-0 z-10 hidden border-b border-[var(--border)] bg-[var(--background)] px-4 py-2 text-xs font-medium text-[var(--muted-foreground)]",
                GRID,
              )}
            >
              <span />
              <span>Origen</span>
              <span>Fecha</span>
              <span>Proveedor / cajero</span>
              <span>Nota original</span>
              <span>Concepto</span>
              <span>Categoría</span>
              <span className="text-right">Monto</span>
            </div>
            <ul className="divide-y divide-[var(--border)]">
              {shown.map((c) => (
                <Row key={c.key} row={c} edit={edits[c.key]} disabled={saving} onChange={onChange} />
              ))}
            </ul>
            {visible.length > limit ? (
              <div className="border-t border-[var(--border)] p-3 text-center">
                <Button type="button" variant="outline" size="sm" onClick={() => setLimit((n) => n + PAGE)}>
                  Mostrar más ({visible.length - limit} restantes)
                </Button>
              </div>
            ) : null}
          </>
        )}
      </div>

      <div className="space-y-2 border-t border-[var(--border)] px-4 py-3">
        {data && error ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {error}
          </p>
        ) : null}
        {missingConcept || tooMany ? (
          <p role="alert" className="text-sm text-red-700 dark:text-red-400">
            {missingConcept ? "Cada gasto seleccionado necesita un concepto." : `Agrega como máximo ${MAX_IMPORT_ITEMS} gastos a la vez.`}
          </p>
        ) : null}
        {leftOut.length ? (
          <p className="text-xs text-[var(--muted-foreground)]" data-testid="extract-learn">
            {leftOut.length === 1
              ? "Al confirmar se recordará la sugerencia que dejaste sin marcar y las parecidas empezarán desmarcadas."
              : `Al confirmar se recordarán las ${leftOut.length} sugerencias que dejaste sin marcar y las parecidas empezarán desmarcadas.`}
          </p>
        ) : null}
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <p className="text-sm" aria-live="polite" data-testid="extract-selected">
            <span className="font-medium">{plural(selected.length, "seleccionado", "seleccionados")}</span>
            {" · "}
            <span className="font-medium tabular-nums">{money(total)}</span>
            {hidden ? <span className="text-[var(--muted-foreground)]"> ({hidden} fuera del filtro)</span> : null}
          </p>
          <div className="flex w-full gap-2 sm:w-auto">
            <Button type="button" variant="outline" disabled={saving} onClick={close}>
              Cancelar
            </Button>
            <Button
              type="button"
              className="flex-1 sm:flex-none"
              disabled={saving || (!selected.length && !skipOnly) || missingConcept || tooMany}
              onClick={() => void confirm()}
            >
              {skipOnly ? (saving ? "Guardando…" : "Recordar omitidos") : saving ? "Agregando…" : "Agregar seleccionados"}
            </Button>
          </div>
        </div>
      </div>
    </dialog>
  );
}
