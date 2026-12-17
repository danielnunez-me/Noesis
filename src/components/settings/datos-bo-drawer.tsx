"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";

type BoKind =
  | "purchase_orders"
  | "stock_adjustments"
  | "inventory_counts"
  | "timecards";

function labelFor(kind: BoKind | null): string {
  switch (kind) {
    case "purchase_orders":
      return "Orden de compra";
    case "stock_adjustments":
      return "Ajuste de stock";
    case "inventory_counts":
      return "Recuento";
    case "timecards":
      return "Ponche / Horas";
    default:
      return "Back Office";
  }
}

export function DatosBoDrawer(props: {
  open: boolean;
  row: Record<string, unknown> | null;
  kind: BoKind | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { open, row, kind, onClose, onSaved } = props;
  const [note, setNote] = useState(String(row?.nota ?? row?.note ?? ""));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (!open || !row || !kind) return null;

  const lines = Array.isArray(row.lines) ? row.lines : [];
  const raw =
    row.raw && typeof row.raw === "object"
      ? (row.raw as Record<string, unknown>)
      : {};

  async function save() {
    if (!row || !kind) return;
    setBusy(true);
    setMsg(null);
    try {
      const payload = {
        ...raw,
        id: row.externalId ?? raw.id,
        notes: note,
        note,
        comment: note,
      };
      const res = await fetch("/api/integrations/loyverse/backoffice/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind, payload }),
      });
      const data = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !data.ok) {
        setMsg(data.message ?? "No se pudo guardar en Back Office");
        return;
      }
      setMsg(data.message ?? "Guardado");
      onSaved();
    } catch {
      setMsg("Error de red al guardar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/30">
      <button
        type="button"
        className="absolute inset-0 cursor-default"
        aria-label="Cerrar"
        onClick={onClose}
      />
      <aside className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--background)] shadow-xl">
        <div className="border-b border-[var(--border)] px-4 py-3">
          <h2 className="font-[family-name:var(--font-display)] text-lg">
            {labelFor(kind)}
          </h2>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            Edición vía Loyverse Back Office (r.loyverse.com) · id{" "}
            {String(row.externalId ?? "—")}
          </p>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            {"numero" in row ? (
              <Field label="Número" value={String(row.numero ?? "—")} />
            ) : null}
            <Field label="Estado" value={String(row.estado ?? "—")} />
            <Field label="Tienda" value={String(row.tienda ?? "—")} />
            {"proveedor" in row ? (
              <Field label="Proveedor" value={String(row.proveedor ?? "—")} />
            ) : null}
            {"motivo" in row ? (
              <Field label="Motivo" value={String(row.motivo ?? "—")} />
            ) : null}
            {"cantidad" in row ? (
              <Field label="Cantidad" value={String(row.cantidad ?? "—")} />
            ) : null}
            {"empleado" in row ? (
              <Field label="Empleado" value={String(row.empleado ?? "—")} />
            ) : null}
            {"merchant" in row ? (
              <Field label="Merchant" value={String(row.merchant ?? "—")} />
            ) : null}
            {"total" in row ? (
              <Field label="Total" value={String(row.total ?? "—")} />
            ) : null}
            {"costoAterrizaje" in row ? (
              <Field
                label="Costo aterrizaje"
                value={String(row.costoAterrizaje ?? "—")}
              />
            ) : null}
            {"horas" in row ? (
              <Field label="Horas" value={String(row.horas ?? "—")} />
            ) : null}
            {"evento" in row ? (
              <Field label="Evento" value={String(row.evento ?? "—")} />
            ) : null}
            {"abierto" in row ? (
              <Field label="Reloj" value={String(row.abierto ?? "—")} />
            ) : null}
          </div>
          {Array.isArray(row.landedCosts) && row.landedCosts.length > 0 ? (
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                Costos aterrizados ({row.landedCosts.length})
              </p>
              <ul className="max-h-32 space-y-1 overflow-y-auto text-xs">
                {row.landedCosts.slice(0, 20).map((lc, i) => {
                  const l =
                    lc && typeof lc === "object"
                      ? (lc as Record<string, unknown>)
                      : {};
                  return (
                    <li
                      key={i}
                      className="rounded border border-[var(--border)] px-2 py-1"
                    >
                      {String(l.name ?? `Costo ${i + 1}`)} · {String(l.amount ?? "—")}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          <label className="block text-xs text-[var(--muted-foreground)]">
            Nota / comentario
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={3}
              className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm text-[var(--foreground)]"
            />
          </label>
          {lines.length > 0 ? (
            <div>
              <p className="mb-1 text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
                Líneas ({lines.length})
              </p>
              <ul className="max-h-48 space-y-1 overflow-y-auto text-xs">
                {lines.slice(0, 40).map((line, i) => {
                  const l =
                    line && typeof line === "object"
                      ? (line as Record<string, unknown>)
                      : {};
                  return (
                    <li
                      key={i}
                      className="rounded border border-[var(--border)] px-2 py-1"
                    >
                      {String(
                        l.name ?? l.itemName ?? l.sku ?? l.wareId ?? `Línea ${i + 1}`,
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
          {msg ? (
            <p className="text-xs text-[var(--muted-foreground)]">{msg}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 py-3">
          <Button type="button" disabled={busy} onClick={() => void save()}>
            {busy ? "Guardando…" : "Guardar en Loyverse"}
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </aside>
    </div>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[11px] uppercase tracking-wide text-[var(--muted-foreground)]">
        {label}
      </p>
      <p className="mt-0.5 break-words">{value}</p>
    </div>
  );
}
