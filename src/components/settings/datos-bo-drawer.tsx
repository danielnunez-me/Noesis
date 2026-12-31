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
      return "Recuento de Inventario";
    case "timecards":
      return "Ponche / Horas";
    default:
      return "Back Office";
  }
}

function fmtNum(v: unknown): string {
  if (v == null || v === "") return "—";
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return String(v);
  return n.toLocaleString("es-VE", {
    minimumFractionDigits: 0,
    maximumFractionDigits: 4,
  });
}

function fmtMoney(v: unknown): string {
  if (v == null || v === "") return "—";
  const n = typeof v === "number" ? v : Number(v);
  if (!Number.isFinite(n)) return String(v);
  return n.toLocaleString("es-VE", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function asFinite(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function lineHasDescuadre(l: Record<string, unknown>): boolean {
  const expected = asFinite(l.expected);
  const count = asFinite(l.count);
  return expected != null && count != null && expected !== count;
}

function lineSummary(kind: BoKind, l: Record<string, unknown>): string {
  if (kind === "inventory_counts") {
    return `Esp. ${fmtNum(l.expected)} · Cont. ${fmtNum(l.count)} · Δ ${fmtNum(l.difference)} · Costo Δ ${fmtMoney(l.costDifference ?? l.amount)}`;
  }
  if (kind === "stock_adjustments") {
    return `Cant. ${fmtNum(l.quantity)} · Costo ${fmtMoney(l.cost ?? l.supplyCost)} · Total ${fmtMoney(l.amount)}`;
  }
  return `Cant. ${fmtNum(l.quantity)} · Costo ${fmtMoney(l.supplyCost)} · Total ${fmtMoney(l.amount)}`;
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
  const [status, setStatus] = useState(String(row?.estado ?? row?.status ?? ""));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  if (!open || !row || !kind) return null;

  const lines = Array.isArray(row.lines) ? row.lines : [];
  const raw =
    row.raw && typeof row.raw === "object"
      ? (row.raw as Record<string, unknown>)
      : {};
  const isCreate =
    Boolean(row.__isNew) ||
    (!row.externalId && !raw.id);
  const isLocalDoc =
    kind === "purchase_orders" ||
    kind === "stock_adjustments" ||
    kind === "inventory_counts";
  const isPo = kind === "purchase_orders";
  const isAdj = kind === "stock_adjustments";
  const isCount = kind === "inventory_counts";
  const received =
    Number(row.recibido ?? row.receivedCurrent ?? 0) > 0 ||
    ["RECEIVED", "CLOSED", "PARTIAL"].includes(
      String(row.estado ?? row.status ?? "").toUpperCase(),
    );
  const countCompleted =
    String(row.estado ?? row.status ?? "").toUpperCase() === "COMPLETED";
  const descuadreCount = isCount
    ? lines.filter(
        (line) =>
          line &&
          typeof line === "object" &&
          lineHasDescuadre(line as Record<string, unknown>),
      ).length
    : 0;

  async function save() {
    if (!row || !kind) return;
    setBusy(true);
    setMsg(null);
    try {
      if (isLocalDoc) {
        const nextStatus = status.trim() || String(row.estado ?? "");
        if (
          isPo &&
          ["CANCELED", "CANCELLED", "CANCEL"].includes(
            nextStatus.toUpperCase(),
          ) &&
          received
        ) {
          setMsg("No se puede cancelar una orden ya recibida (regla POS).");
          return;
        }
        if (
          isCount &&
          countCompleted &&
          nextStatus.toUpperCase() !== "COMPLETED"
        ) {
          setMsg(
            "No se puede reabrir un recuento COMPLETED (regla POS).",
          );
          return;
        }
        const res = await fetch("/api/integrations/loyverse/backoffice/write", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            kind,
            localOnly: true,
            payload: {
              ...(row.externalId || raw.id
                ? { id: row.externalId ?? raw.id }
                : {}),
              comment: note,
              notes: note,
              note,
              // Stock adjustments have no status in Loyverse BO.
              ...(isAdj ? {} : { status: nextStatus || undefined }),
              reason: row.motivo,
              supplierName: row.proveedor,
              storeName: row.tienda,
              totalAmount: row.total,
              quantityAdjusted: row.cantidad,
              merchantName: row.empleado,
              employeeName: row.empleado,
              numero: row.numero,
              order: row.numero,
              code: row.numero,
            },
          }),
        });
        const data = (await res.json()) as { ok?: boolean; message?: string };
        if (!res.ok || !data.ok) {
          setMsg(data.message ?? "No se pudo guardar localmente");
          return;
        }
        setMsg(data.message ?? "Guardado local");
        onSaved();
        return;
      }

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

  const statusOptions = isPo
    ? ["OPEN", "CLOSED", "RECEIVED", "PARTIAL", "CANCELED"]
    : isCount
      ? ["IN_PROGRESS", "COMPLETED", "CANCELED"]
      : [];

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
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-[family-name:var(--font-display)] text-lg">
              {isCreate ? `Nuevo · ${labelFor(kind)}` : labelFor(kind)}
            </h2>
            {descuadreCount > 0 ? (
              <span className="inline-flex items-center rounded border border-rose-600/40 bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-rose-950 dark:border-rose-500/40 dark:bg-rose-900/50 dark:text-rose-50">
                Descuadre · {descuadreCount}
              </span>
            ) : null}
          </div>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            {isLocalDoc
              ? isCreate
                ? "Creación solo local en Noesis (sin escritura a Loyverse)"
                : "Edición solo local en Noesis (sin escritura a Loyverse) · id "
              : "Edición vía Loyverse Back Office (r.loyverse.com) · id "}
            {isCreate && isLocalDoc ? null : String(row.externalId ?? "—")}
          </p>
        </div>
        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 text-sm">
          <div className="grid grid-cols-2 gap-3">
            {"numero" in row ? (
              <Field label="Número" value={String(row.numero ?? "—")} />
            ) : null}
            {/* Stock adjustments have no status in Loyverse BO. */}
            {!isAdj && "estado" in row ? (
              <Field label="Estado" value={String(row.estado ?? "—")} />
            ) : null}
            <Field label="Tienda" value={String(row.tienda ?? "—")} />
            {"proveedor" in row ? (
              <Field label="Proveedor" value={String(row.proveedor ?? "—")} />
            ) : null}
            {"motivo" in row ? (
              <Field label="Motivo" value={String(row.motivo ?? "—")} />
            ) : null}
            {"cantidad" in row ? (
              <Field label="Cantidad" value={fmtNum(row.cantidad)} />
            ) : null}
            {"empleado" in row ? (
              <Field
                label={isCount ? "Empleado responsable" : "Empleado"}
                value={String(row.empleado ?? "—")}
              />
            ) : null}
            {"merchant" in row ? (
              <Field label="Merchant" value={String(row.merchant ?? "—")} />
            ) : null}
            {"total" in row ? (
              <Field label="Total" value={fmtMoney(row.total)} />
            ) : null}
            {"costoAterrizaje" in row ? (
              <Field
                label="Costo aterrizaje"
                value={fmtMoney(row.costoAterrizaje)}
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
          {isPo || isCount ? (
            <label className="block text-xs text-[var(--muted-foreground)]">
              Estado (local)
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                disabled={isCount && countCompleted}
                className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-sm text-[var(--foreground)] disabled:opacity-60"
              >
                {[status, ...statusOptions]
                  .filter((v, i, a) => v && a.indexOf(v) === i)
                  .map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
              </select>
              <span className="mt-1 block text-[11px]">
                {isPo
                  ? "Cancelar solo si aún no hay recepción. Sin escritura a Loyverse."
                  : countCompleted
                    ? "COMPLETED: solo se puede editar la nota (regla POS)."
                    : "Sin escritura a Loyverse."}
              </span>
            </label>
          ) : null}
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
                      {String(l.name ?? `Costo ${i + 1}`)} ·{" "}
                      {fmtMoney(l.amount)}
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
                Líneas ({lines.length}
                {descuadreCount > 0 ? ` · ${descuadreCount} descuadre` : ""})
              </p>
              <ul className="max-h-[28rem] space-y-1 overflow-y-auto text-xs">
                {lines.map((line, i) => {
                  const l =
                    line && typeof line === "object"
                      ? (line as Record<string, unknown>)
                      : {};
                  const name = String(
                    l.name ?? l.itemName ?? l.sku ?? l.wareId ?? `Línea ${i + 1}`,
                  );
                  const variant = l.variantName
                    ? ` · ${String(l.variantName)}`
                    : "";
                  const mismatch = isCount && lineHasDescuadre(l);
                  return (
                    <li
                      key={i}
                      className={
                        mismatch
                          ? "rounded border border-rose-600/40 bg-rose-50 px-2 py-1.5 dark:border-rose-500/40 dark:bg-rose-950/30"
                          : "rounded border border-[var(--border)] px-2 py-1.5"
                      }
                    >
                      <div className="flex flex-wrap items-center gap-1.5">
                        <p className="font-medium">
                          {name}
                          {variant}
                        </p>
                        {mismatch ? (
                          <span className="inline-flex shrink-0 items-center rounded border border-rose-600/40 bg-rose-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-rose-950 dark:border-rose-500/40 dark:bg-rose-900/50 dark:text-rose-50">
                            Descuadre
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-0.5 text-[var(--muted-foreground)]">
                        {lineSummary(kind, l)}
                      </p>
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
            {busy
              ? "Guardando…"
              : isLocalDoc
                ? "Guardar local"
                : "Guardar en Loyverse"}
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
