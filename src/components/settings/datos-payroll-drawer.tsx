"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ymdCaracas } from "@/components/settings/datos-filter-drawer";

const PAYMENT_METHODS = [
  { value: "transferencia", label: "Transferencia" },
  { value: "efectivo", label: "Efectivo" },
  { value: "cheque", label: "Cheque" },
  { value: "otro", label: "Otro" },
];

const STATUSES = [
  { value: "pendiente", label: "Pendiente" },
  { value: "pagado", label: "Pagado" },
];

type EmployeeOpt = { externalId: string; name: string };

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

function money(v: string): number {
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

function fmt(n: number): string {
  return n.toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/**
 * Solo Local Nómina drawer — linked to Empleados mirror; never Loyverse.
 */
export function DatosPayrollDrawer(props: Props) {
  const { open, row, readOnly = false, onClose, onSaved, onError } = props;
  const isCreate = Boolean(row?.__isNew) || !row?.id;
  const [employees, setEmployees] = useState<EmployeeOpt[]>([]);
  const [employeeExternalId, setEmployeeExternalId] = useState("");
  const [periodoInicio, setPeriodoInicio] = useState("");
  const [periodoFin, setPeriodoFin] = useState("");
  const [salarioBase, setSalarioBase] = useState("");
  const [horasExtra, setHorasExtra] = useState("");
  const [comisiones, setComisiones] = useState("");
  const [bonos, setBonos] = useState("");
  const [deducciones, setDeducciones] = useState("");
  const [metodoPago, setMetodoPago] = useState("transferencia");
  const [fechaPago, setFechaPago] = useState("");
  const [estado, setEstado] = useState("pendiente");
  const [notas, setNotas] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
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
        const opts = (data.rows ?? [])
          .map((r) => ({
            externalId: String(r.externalId ?? "").trim(),
            name: String(r.name ?? "").trim() || String(r.externalId ?? ""),
          }))
          .filter((r) => r.externalId);
        opts.sort((a, b) =>
          a.name.localeCompare(b.name, "es", { sensitivity: "base" }),
        );
        setEmployees(opts);
      } catch {
        /* ignore — select still works with current row */
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open]);

  useEffect(() => {
    if (!open || !row) return;
    setEmployeeExternalId(
      String(row.employeeExternalId ?? row.empleadoExternalId ?? ""),
    );
    setPeriodoInicio(ymd(row.periodoInicio ?? row.periodStart) || ymdCaracas());
    setPeriodoFin(ymd(row.periodoFin ?? row.periodEnd) || ymdCaracas());
    setSalarioBase(
      row.salarioBase != null || row.baseSalary != null
        ? String(row.salarioBase ?? row.baseSalary)
        : "",
    );
    setHorasExtra(
      row.horasExtra != null || row.overtimePay != null
        ? String(row.horasExtra ?? row.overtimePay)
        : "",
    );
    setComisiones(
      row.comisiones != null || row.commissions != null
        ? String(row.comisiones ?? row.commissions)
        : "",
    );
    setBonos(
      row.bonos != null || row.bonuses != null
        ? String(row.bonos ?? row.bonuses)
        : "",
    );
    setDeducciones(
      row.deducciones != null || row.deductions != null
        ? String(row.deducciones ?? row.deductions)
        : "",
    );
    setMetodoPago(
      String(row.metodoPago ?? row.paymentMethod ?? "transferencia"),
    );
    setFechaPago(ymd(row.fechaPago ?? row.paidAt));
    setEstado(
      String(row.estado ?? row.status ?? "pendiente").toLowerCase() === "pagado"
        ? "pagado"
        : "pendiente",
    );
    setNotas(String(row.notas ?? row.notes ?? "").replace(/^—$/, ""));
  }, [open, row]);

  const netTotal = useMemo(
    () =>
      money(salarioBase) +
      money(horasExtra) +
      money(comisiones) +
      money(bonos) -
      money(deducciones),
    [salarioBase, horasExtra, comisiones, bonos, deducciones],
  );

  const employeeOptions = useMemo(() => {
    const map = new Map(employees.map((e) => [e.externalId, e]));
    const curId = employeeExternalId.trim();
    const curName = String(row?.empleado ?? row?.employeeName ?? "").trim();
    if (curId && !map.has(curId)) {
      map.set(curId, { externalId: curId, name: curName || curId });
    }
    return Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name, "es", { sensitivity: "base" }),
    );
  }, [employees, employeeExternalId, row]);

  if (!open || !row) return null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (readOnly) return;
    if (!employeeExternalId.trim()) {
      onError("Selecciona un empleado.");
      return;
    }
    setSaving(true);
    try {
      const selected = employeeOptions.find(
        (e) => e.externalId === employeeExternalId,
      );
      const res = await fetch("/api/settings/datos/nomina", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: isCreate ? undefined : String(row.id),
          employeeExternalId,
          employeeName: selected?.name,
          periodStart: periodoInicio,
          periodEnd: periodoFin,
          baseSalary: salarioBase || "0",
          overtimePay: horasExtra || "0",
          commissions: comisiones || "0",
          bonuses: bonos || "0",
          deductions: deducciones || "0",
          paymentMethod: metodoPago,
          paidAt: fechaPago || null,
          status: estado,
          notes: notas,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        created?: boolean;
        netTotal?: string;
      };
      if (!res.ok) throw new Error(data.error ?? "No se pudo guardar");
      const neto =
        data.netTotal != null
          ? ` · Neto: ${fmt(Number(data.netTotal))}`
          : ` · Neto: ${fmt(netTotal)}`;
      onSaved(
        (data.created
          ? "Nómina creada (Solo Local)."
          : "Nómina actualizada (Solo Local).") + neto,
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
                ? "Ver nómina"
                : isCreate
                  ? "Nuevo · Nómina"
                  : "Editar nómina"}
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
            className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm"
          >
            <label className="block">
              Empleado *
              <select
                required
                value={employeeExternalId}
                onChange={(e) => setEmployeeExternalId(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2"
              >
                <option value="">Seleccionar…</option>
                {employeeOptions.map((e) => (
                  <option key={e.externalId} value={e.externalId}>
                    {e.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="block">
                Período inicio *
                <input
                  type="date"
                  required
                  value={periodoInicio}
                  onChange={(e) => setPeriodoInicio(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                />
              </label>
              <label className="block">
                Período fin *
                <input
                  type="date"
                  required
                  value={periodoFin}
                  onChange={(e) => setPeriodoFin(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                />
              </label>
            </div>
            <label className="block">
              Salario base *
              <input
                type="number"
                required
                step="0.01"
                min="0"
                value={salarioBase}
                onChange={(e) => setSalarioBase(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <label className="block">
                Horas extra
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={horasExtra}
                  onChange={(e) => setHorasExtra(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                />
              </label>
              <label className="block">
                Comisiones
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={comisiones}
                  onChange={(e) => setComisiones(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                />
              </label>
              <label className="block">
                Bonos
                <input
                  type="number"
                  step="0.01"
                  min="0"
                  value={bonos}
                  onChange={(e) => setBonos(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                />
              </label>
            </div>
            <label className="block">
              Deducciones
              <input
                type="number"
                step="0.01"
                min="0"
                value={deducciones}
                onChange={(e) => setDeducciones(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <p className="rounded-md border border-[var(--border)] bg-[var(--muted)]/40 px-3 py-2 text-sm">
              Total neto (auto):{" "}
              <span className="font-medium tabular-nums">{fmt(netTotal)}</span>
            </p>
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
              Fecha de pago
              <input
                type="date"
                value={fechaPago}
                onChange={(e) => setFechaPago(e.target.value)}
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
                {STATUSES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              Notas
              <textarea
                value={notas}
                onChange={(e) => setNotas(e.target.value)}
                rows={3}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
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
