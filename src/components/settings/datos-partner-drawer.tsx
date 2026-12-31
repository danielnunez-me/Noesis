"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ymdCaracas } from "@/components/settings/datos-filter-drawer";

const STATUSES = [
  { value: "activo", label: "Activo" },
  { value: "inactivo", label: "Inactivo" },
];

type Props = {
  open: boolean;
  row: Record<string, unknown> | null;
  /** Sum of ownership % for other non-deleted partners (excludes this row). */
  otherOwnershipPercent: number;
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

function parsePct(v: string): number {
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : 0;
}

/**
 * Solo Local Socios drawer — Postgres only, never Loyverse.
 */
export function DatosPartnerDrawer(props: Props) {
  const { open, row, otherOwnershipPercent, onClose, onSaved, onError } =
    props;
  const isCreate = Boolean(row?.__isNew) || !row?.id;
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [email, setEmail] = useState("");
  const [participacion, setParticipacion] = useState("");
  const [capital, setCapital] = useState("");
  const [fechaIngreso, setFechaIngreso] = useState("");
  const [estado, setEstado] = useState("activo");
  const [notas, setNotas] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || !row) return;
    setNombre(String(row.nombreCompleto ?? row.fullName ?? row.nombre ?? ""));
    setTelefono(String(row.telefono ?? row.phone ?? ""));
    setEmail(String(row.email ?? ""));
    setParticipacion(
      row.participacionPct != null || row.ownershipPercent != null
        ? String(row.participacionPct ?? row.ownershipPercent)
        : "",
    );
    setCapital(
      row.capital != null || row.inversion != null
        ? String(row.capital ?? row.inversion)
        : "",
    );
    setFechaIngreso(
      ymd(row.fechaIngreso ?? row.joinedAt) || ymdCaracas(),
    );
    setEstado(
      String(row.estado ?? row.status ?? "activo").toLowerCase() === "inactivo"
        ? "inactivo"
        : "activo",
    );
    setNotas(String(row.notas ?? row.notes ?? ""));
  }, [open, row]);

  const draftPct = parsePct(participacion);
  const projectedTotal = useMemo(
    () => otherOwnershipPercent + draftPct,
    [otherOwnershipPercent, draftPct],
  );

  if (!open || !row) return null;

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await fetch("/api/settings/datos/socios", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: isCreate ? undefined : String(row.id),
          fullName: nombre,
          phone: telefono,
          email,
          ownershipPercent: participacion,
          capital: capital === "" ? null : capital,
          joinedAt: fechaIngreso,
          status: estado,
          notes: notas,
        }),
      });
      const data = (await res.json()) as {
        error?: string;
        created?: boolean;
        totalOwnershipPercent?: number;
      };
      if (!res.ok) throw new Error(data.error ?? "No se pudo guardar");
      const total =
        data.totalOwnershipPercent != null
          ? ` · Total asignado: ${Number(data.totalOwnershipPercent).toLocaleString("es-VE", { maximumFractionDigits: 2 })}%`
          : "";
      onSaved(
        (data.created
          ? "Socio creado (Solo Local)."
          : "Socio actualizado (Solo Local).") + total,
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
              {isCreate ? "Nuevo · Socios" : "Editar socio"}
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              Solo Local · participación en utilidad neta · nunca Loyverse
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
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4 text-sm">
            <label className="block">
              Nombre completo *
              <input
                required
                value={nombre}
                onChange={(e) => setNombre(e.target.value)}
                maxLength={160}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block">
                Teléfono
                <input
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  maxLength={40}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                />
              </label>
              <label className="block">
                Email
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={120}
                  className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
                />
              </label>
            </div>
            <label className="block">
              % participación *
              <input
                type="number"
                required
                step="0.01"
                min="0"
                value={participacion}
                onChange={(e) => setParticipacion(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <p
              className={
                projectedTotal > 100
                  ? "text-xs text-amber-700 dark:text-amber-400"
                  : "text-xs text-[var(--muted-foreground)]"
              }
            >
              Total asignado (proyección):{" "}
              {projectedTotal.toLocaleString("es-VE", {
                maximumFractionDigits: 2,
              })}
              %
              {projectedTotal > 100 ? " · supera 100%" : ""}
            </p>
            <label className="block">
              Capital / inversión
              <input
                type="number"
                step="0.01"
                min="0"
                value={capital}
                onChange={(e) => setCapital(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2"
              />
            </label>
            <label className="block">
              Fecha ingreso
              <input
                type="date"
                value={fechaIngreso}
                onChange={(e) => setFechaIngreso(e.target.value)}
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
          </div>
          <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 py-3">
            <Button type="submit" disabled={saving}>
              {saving ? "Guardando…" : "Guardar local"}
            </Button>
            <Button type="button" variant="outline" onClick={onClose}>
              Cancelar
            </Button>
          </div>
        </form>
      </aside>
    </div>
  );
}
