"use client";

import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  businessToday,
  FIXED_PAYROLL_FREQUENCIES,
  frequencyOptions,
  nextPaymentDate,
  PAYROLL_PAYMENT_METHODS,
  RECURRING_STATUSES,
  resolveAnchor,
  STAFF_EXPENSE_CATEGORIES,
  STAFF_EXPENSE_FREQUENCIES,
  staffExpenseStatuses,
  statusOptions,
  type Option,
} from "@/modules/datos/payroll-plan";

export type PayrollPlanKind = "nomina_fija" | "gastos_personal";

type Props = {
  kind: PayrollPlanKind;
  row: Record<string, unknown>;
  readOnly?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
};

const INPUT =
  "mt-1 w-full min-w-0 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2";

function str(v: unknown, fallback = ""): string {
  return v == null || v === "—" ? fallback : String(v);
}

function amountInput(v: unknown): string {
  const n = Number(v);
  return v == null || v === "" || !Number.isFinite(n) ? "" : String(n);
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block min-w-0">
      {label}
      {children}
    </label>
  );
}

function Select({
  value,
  onChange,
  options,
  required,
}: {
  value: string;
  onChange: (v: string) => void;
  options: Option[];
  required?: boolean;
}) {
  return (
    <select
      required={required}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className={INPUT}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}

/** Solo Local drawer for Nómina Fija and Gastos de Personal. */
export function DatosPayrollPlanDrawer({
  kind,
  row,
  readOnly = false,
  onClose,
  onSaved,
}: Props) {
  const fixed = kind === "nomina_fija";
  const isCreate = Boolean(row.__isNew) || !row.id;
  const initialFrequency = str(row.frecuencia, fixed ? "mensual" : "unico");
  const anchor = str(fixed ? row.fechaBase : row.fecha);

  const [employees, setEmployees] = useState<Option[]>([]);
  const [employee, setEmployee] = useState(str(row.employeeExternalId));
  const [amount, setAmount] = useState(
    amountInput(fixed ? row.salarioBase : row.monto),
  );
  const [frequency, setFrequency] = useState(initialFrequency);
  const [method, setMethod] = useState(str(row.metodoPago, "transferencia"));
  const [status, setStatus] = useState(
    str(row.estado, staffExpenseStatuses(initialFrequency)[0]),
  );
  const [date, setDate] = useState(
    (fixed ? str(row.proximoPago, anchor) : anchor) || businessToday(),
  );
  const [category, setCategory] = useState(str(row.categoria, "seguro_medico"));
  const [concept, setConcept] = useState(str(row.concepto));
  const [notes, setNotes] = useState(str(row.notas));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (readOnly) return;
    let cancelled = false;
    void (async () => {
      try {
        const res = await fetch(
          "/api/settings/datos?resource=empleados&limit=2000",
        );
        const data = (await res.json()) as {
          rows?: Array<{ externalId?: string; name?: string }>;
        };
        if (cancelled || !res.ok) return;
        setEmployees(
          (data.rows ?? [])
            .map((r) => ({
              value: str(r.externalId).trim(),
              label: str(r.name).trim() || str(r.externalId),
            }))
            .filter((o) => o.value),
        );
      } catch {
        if (!cancelled) setError("No se pudo cargar la lista de empleados.");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [readOnly]);

  const employeeOptions = useMemo(() => {
    const list = [...employees];
    const current = str(row.employeeExternalId);
    if (current && !list.some((o) => o.value === current)) {
      list.push({ value: current, label: str(row.empleado, current) });
    }
    list.sort((a, b) =>
      a.label.localeCompare(b.label, "es", { sensitivity: "base" }),
    );
    return [
      { value: "", label: fixed ? "Seleccionar…" : "General (todo el personal)" },
      ...list,
    ];
  }, [employees, row, fixed]);

  const recurring = frequency !== "unico";
  const scheduleAnchor =
    fixed && !isCreate
      ? resolveAnchor({
          submitted: date,
          frequency,
          existing: { anchor, frequency: initialFrequency },
        })
      : date;
  const upcoming =
    recurring && status === "activo" && !row.deletedAt && date
      ? nextPaymentDate(frequency, scheduleAnchor)
      : null;

  function changeFrequency(next: string) {
    setFrequency(next);
    const allowed = staffExpenseStatuses(next);
    if (!allowed.includes(status)) setStatus(allowed[0]);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    setSaving(true);
    setError(null);
    const common = {
      id: isCreate ? undefined : String(row.id),
      employeeExternalId: employee,
      frequency,
      status,
    };
    try {
      const res = await fetch(
        fixed
          ? "/api/settings/datos/nomina-fija"
          : "/api/settings/datos/gastos-personal",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(
            fixed
              ? {
                  ...common,
                  baseSalary: amount,
                  paymentMethod: method,
                  nextPayment: date,
                }
              : {
                  ...common,
                  category,
                  concept,
                  amount,
                  paymentMethod: method,
                  expenseDate: date,
                  notes,
                },
          ),
        },
      );
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        created?: boolean;
      };
      if (!res.ok) throw new Error(data.error ?? "No se pudo guardar");
      onSaved(
        fixed
          ? `Nómina fija ${data.created ? "creada" : "actualizada"} (Solo Local).`
          : `Gasto de personal ${data.created ? "creado" : "actualizado"} (Solo Local).`,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al guardar");
    } finally {
      setSaving(false);
    }
  }

  const noun = fixed ? "nómina fija" : "gasto de personal";
  const title = readOnly
    ? `Ver ${noun}`
    : isCreate
      ? `Nuevo · ${fixed ? "Nómina fija" : "Gasto de personal"}`
      : `Editar ${noun}`;

  const amountField = (
    <Field label={fixed ? "Salario base *" : "Monto *"}>
      <input
        type="number"
        inputMode="decimal"
        required
        step="0.01"
        min="0"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        className={INPUT}
      />
    </Field>
  );
  const frequencyField = (
    <Field label="Frecuencia *">
      <Select
        value={frequency}
        onChange={changeFrequency}
        options={frequencyOptions(
          fixed ? FIXED_PAYROLL_FREQUENCIES : STAFF_EXPENSE_FREQUENCIES,
        )}
      />
    </Field>
  );
  const dateField = (
    <Field
      label={
        fixed ? "Próximo pago *" : recurring ? "Fecha de inicio *" : "Fecha *"
      }
    >
      <input
        type="date"
        required
        min="1900-01-01"
        max="2999-12-31"
        value={date}
        onChange={(e) => setDate(e.target.value)}
        className={INPUT}
      />
    </Field>
  );
  const statusField = (
    <Field label="Estado *">
      <Select
        value={status}
        onChange={setStatus}
        options={statusOptions(
          fixed ? RECURRING_STATUSES : staffExpenseStatuses(frequency),
        )}
      />
    </Field>
  );

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-black/45"
        aria-label="Cerrar panel"
        onClick={onClose}
      />
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--background)] shadow-xl"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div>
            <h2 className="font-[family-name:var(--font-display)] text-lg">
              {title}
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              {readOnly
                ? "Solo lectura · Solo Local"
                : "Solo Local · vinculada a Empleados · nunca Loyverse"}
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
            className="min-h-0 min-w-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm"
          >
            <Field label={fixed ? "Empleado *" : "Empleado"}>
              <Select
                required={fixed}
                value={employee}
                onChange={setEmployee}
                options={employeeOptions}
              />
            </Field>
            {fixed ? (
              <>
                {amountField}
                {frequencyField}
                <Field label="Método de pago *">
                  <Select
                    value={method}
                    onChange={setMethod}
                    options={PAYROLL_PAYMENT_METHODS}
                  />
                </Field>
                {statusField}
                {dateField}
              </>
            ) : (
              <>
                <Field label="Categoría *">
                  <Select
                    value={category}
                    onChange={setCategory}
                    options={STAFF_EXPENSE_CATEGORIES}
                  />
                </Field>
                <Field label="Concepto *">
                  <input
                    required
                    maxLength={120}
                    value={concept}
                    onChange={(e) => setConcept(e.target.value)}
                    className={INPUT}
                  />
                </Field>
                {amountField}
                {frequencyField}
                <Field label="Método de pago *">
                  <Select
                    value={method}
                    onChange={setMethod}
                    options={PAYROLL_PAYMENT_METHODS}
                  />
                </Field>
                {dateField}
                {statusField}
              </>
            )}
            {recurring ? (
              <div className="rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-3 py-2 text-sm">
                <p>
                  Próximo pago calculado:{" "}
                  <span className="font-medium tabular-nums">
                    {upcoming ?? "—"}
                  </span>
                </p>
                <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                  {upcoming
                    ? "Avanza automáticamente según la frecuencia. En meses cortos se usa el último día."
                    : "Sin pagos programados mientras no esté activo."}
                </p>
              </div>
            ) : null}
            {fixed ? null : (
              <Field label="Notas">
                <textarea
                  rows={3}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  className={INPUT}
                />
              </Field>
            )}
          </fieldset>
          {error ? (
            <p role="alert" className="px-4 pb-2 text-sm text-red-700">
              {error}
            </p>
          ) : null}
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
