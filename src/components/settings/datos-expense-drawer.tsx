"use client";

import { useEffect, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ymdCaracas } from "@/components/settings/datos-filter-drawer";

const CATEGORIES = [
  { value: "general", label: "General" },
  { value: "alquiler", label: "Alquiler" },
  { value: "servicios", label: "Servicios" },
  { value: "nomina", label: "Nómina" },
  { value: "proveedores", label: "Proveedores" },
  { value: "transporte", label: "Transporte" },
  { value: "marketing", label: "Marketing" },
  { value: "impuestos", label: "Impuestos" },
  { value: "mantenimiento", label: "Mantenimiento" },
  { value: "otros", label: "Otros" },
];

const PAYMENT_METHODS = [
  { value: "efectivo", label: "Efectivo" },
  { value: "transferencia", label: "Transferencia" },
  { value: "tarjeta", label: "Tarjeta" },
  { value: "cheque", label: "Cheque" },
  { value: "otro", label: "Otro" },
];

const STATUSES = [
  { value: "pendiente", label: "Pendiente" },
  { value: "pagado", label: "Pagado" },
  { value: "anulado", label: "Anulado" },
];

type Props = {
  open: boolean;
  row: Record<string, unknown> | null;
  readOnly?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
  onError: (message: string) => void;
};

function ymd(v: unknown): string {
  if (!v) return "";
  if (typeof v === "string" && /^\d{4}-\d{2}-\d{2}/.test(v)) {
    return v.slice(0, 10);
  }
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return "";
  return ymdCaracas(d);
}

/**
 * Solo Local Gastos/Egresos drawer — Postgres only, never Loyverse.
 */
export function DatosExpenseDrawer(props: Props) {
  const { open, row, readOnly = false, onClose, onSaved, onError } = props;
  const isProjected = Boolean(row?.esProyectado);
  const isCreate = Boolean(row?.__isNew) || (!row?.id && !isProjected);
  const [fecha, setFecha] = useState("");
  const [categoria, setCategoria] = useState("general");
  const [concepto, setConcepto] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [payee, setPayee] = useState("");
  const [metodoPago, setMetodoPago] = useState("efectivo");
  const [monto, setMonto] = useState("");
  const [estado, setEstado] = useState("pagado");
  const [comprobante, setComprobante] = useState("");
  const [notas, setNotas] = useState("");
  const [hacerRecurrente, setHacerRecurrente] = useState(false);
  const [frecuencia, setFrecuencia] = useState("mensual");
  const [intervalo, setIntervalo] = useState("1");
  const [diaEjecucion, setDiaEjecucion] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !row) return;
    setFecha(
      ymd(row.occurrenceDate ?? row.fecha ?? row.expenseDate) || ymdCaracas(),
    );
    setCategoria(String(row.categoria ?? row.category ?? "general"));
    setConcepto(String(row.concepto ?? row.concept ?? ""));
    setDescripcion(
      String(row.descripcion ?? row.description ?? "").replace(/^—$/, ""),
    );
    setPayee(
      String(row.proveedor ?? row.beneficiario ?? row.payee ?? "").replace(
        /^—$/,
        "",
      ),
    );
    setMetodoPago(String(row.metodoPago ?? row.paymentMethod ?? "efectivo"));
    setMonto(
      row.monto != null || row.amount != null
        ? String(row.monto ?? row.amount)
        : "",
    );
    const st = String(row.estado ?? row.status ?? "pagado");
    setEstado(!readOnly && st === "programado" ? "pagado" : st);
    setComprobante(
      String(row.comprobante ?? row.receiptNumber ?? "").replace(/^—$/, ""),
    );
    setNotas(String(row.notas ?? row.notes ?? "").replace(/^—$/, ""));
    setHacerRecurrente(false);
    setFrecuencia("mensual");
    setIntervalo("1");
    setDiaEjecucion("");
  }, [open, row, readOnly]);

  if (!open || !row) return null;
  const current = row;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    setSaving(true);
    try {
      const res = await fetch("/api/settings/datos/gastos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: isCreate ? undefined : String(current.id),
          expenseDate: fecha,
          category: categoria,
          concept: concepto,
          description: descripcion,
          payee,
          paymentMethod: metodoPago,
          amount: monto,
          status: estado,
          receiptNumber: comprobante,
          notes: notas,
          materialize: isProjected || undefined,
          esProyectado: isProjected || undefined,
          recurrenteId: isProjected
            ? String(current.recurrenteId ?? "")
            : undefined,
          occurrenceDate: isProjected
            ? String(current.occurrenceDate ?? fecha)
            : undefined,
          hacerRecurrente:
            isCreate && hacerRecurrente
              ? {
                  frecuencia,
                  intervalo,
                  diaEjecucion: diaEjecucion || undefined,
                }
              : undefined,
        }),
      });
      const data = (await res.json()) as { error?: string; created?: boolean };
      if (!res.ok) throw new Error(data.error ?? "No se pudo guardar");
      onSaved(
        isProjected
          ? "Gasto recurrente registrado (Solo Local)."
          : data.created
            ? hacerRecurrente
              ? "Gasto y plantilla recurrente creados (Solo Local)."
              : "Gasto creado (Solo Local)."
            : "Gasto actualizado (Solo Local).",
      );
      onClose();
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
              {readOnly
                ? "Ver gasto"
                : isProjected
                  ? "Registrar gasto programado"
                  : isCreate
                    ? "Nuevo · Egresos"
                    : "Editar gasto"}
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              {readOnly
                ? "Solo lectura · Solo Local"
                : isProjected
                  ? "Crea el movimiento real de este período · no cambia la plantilla"
                  : "Solo Local · nunca se escribe a Loyverse"}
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
          onSubmit={(e) => void onSubmit(e)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <fieldset
            disabled={readOnly}
            className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm"
          >
            <label className="block">
              Fecha *
              <input
                type="date"
                required
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="block">
              Categoría *
              <select
                value={categoria}
                onChange={(e) => setCategoria(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2"
              >
                {CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Concepto *
              <input
                required
                value={concepto}
                onChange={(e) => setConcepto(e.target.value)}
                maxLength={120}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="block">
              Descripción
              <textarea
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                rows={2}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="block">
              Proveedor / beneficiario
              <input
                value={payee}
                onChange={(e) => setPayee(e.target.value)}
                maxLength={120}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="block">
              Método de pago *
              <select
                value={metodoPago}
                onChange={(e) => setMetodoPago(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2"
              >
                {PAYMENT_METHODS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Monto *
              <input
                type="number"
                required
                step="0.01"
                min="0"
                value={monto}
                onChange={(e) => setMonto(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="block">
              Estado *
              <select
                value={estado}
                onChange={(e) => setEstado(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2"
              >
                {readOnly && estado === "programado" ? (
                  <option value="programado">Programado</option>
                ) : null}
                {STATUSES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Nº comprobante / recibo
              <input
                value={comprobante}
                onChange={(e) => setComprobante(e.target.value)}
                maxLength={64}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="block">
              Notas
              <textarea
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                rows={2}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            {isCreate && !isProjected ? (
              <div className="space-y-3 rounded-md border border-[var(--border)] px-3 py-3">
                <label className="flex cursor-pointer items-center gap-2">
                  <input
                    type="checkbox"
                    checked={hacerRecurrente}
                    onChange={(e) => setHacerRecurrente(e.target.checked)}
                  />
                  Hacer recurrente
                </label>
                {hacerRecurrente ? (
                  <>
                    <label className="block">
                      Frecuencia
                      <select
                        value={frecuencia}
                        onChange={(e) => setFrecuencia(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2"
                      >
                        <option value="diario">Diario</option>
                        <option value="semanal">Semanal</option>
                        <option value="quincenal">Quincenal</option>
                        <option value="mensual">Mensual</option>
                        <option value="anual">Anual</option>
                      </select>
                    </label>
                    <label className="block">
                      Intervalo
                      <input
                        type="number"
                        min="1"
                        value={intervalo}
                        onChange={(e) => setIntervalo(e.target.value)}
                        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                      />
                    </label>
                    <label className="block">
                      Día de ejecución
                      <input
                        type="number"
                        min="0"
                        max="31"
                        value={diaEjecucion}
                        onChange={(e) => setDiaEjecucion(e.target.value)}
                        placeholder="31 = último día en meses cortos"
                        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                      />
                    </label>
                  </>
                ) : null}
              </div>
            ) : null}
          </fieldset>
          <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 py-3">
            {readOnly ? (
              <Button type="button" variant="outline" onClick={onClose}>
                Cerrar
              </Button>
            ) : (
              <>
                <Button type="submit" disabled={saving}>
                  {saving ? "Guardando…" : "Guardar local"}
                </Button>
                <Button type="button" variant="outline" onClick={onClose}>
                  Cancelar
                </Button>
              </>
            )}
          </div>
        </form>
      </aside>
    </div>
  );
}
