"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

type ShiftRow = Record<string, unknown>;

function money(v: unknown): string {
  if (v == null || v === "") return "—";
  const n = typeof v === "number" ? v : Number(String(v));
  if (Number.isFinite(n)) {
    return n.toLocaleString("es", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 4,
    });
  }
  return String(v);
}

function when(v: unknown): string {
  if (v == null || v === "") return "—";
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString("es-VE", {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

function text(v: unknown): string {
  if (v == null || v === "") return "—";
  return String(v);
}

/** actual − expected; Spanish label for drawer. */
function descuadreLabel(
  descuadre: unknown,
  actual: unknown,
  expected: unknown,
): string {
  let diff: number | null =
    typeof descuadre === "number" && Number.isFinite(descuadre)
      ? descuadre
      : descuadre != null && descuadre !== ""
        ? Number(String(descuadre))
        : null;
  if (diff == null || !Number.isFinite(diff)) {
    const a = actual == null || actual === "" ? null : Number(String(actual));
    const e =
      expected == null || expected === "" ? null : Number(String(expected));
    if (a == null || e == null || !Number.isFinite(a) || !Number.isFinite(e)) {
      return "—";
    }
    diff = Number((a - e).toFixed(4));
  }
  if (diff === 0) return "Cuadrado (0)";
  const abs = money(Math.abs(diff));
  return diff > 0 ? `Sobra ${abs}` : `Falta ${abs}`;
}

function Field({
  label,
  value,
}: {
  label: string;
  value: string;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)] gap-2 text-sm">
      <dt className="text-[var(--muted-foreground)]">{label}</dt>
      <dd className="truncate text-right font-medium text-[var(--foreground)]" title={value}>
        {value}
      </dd>
    </div>
  );
}

function Section({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <section className="space-y-2">
      <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
        {title}
      </h3>
      <dl className="space-y-2">{children}</dl>
    </section>
  );
}

/**
 * Read-only detail for Loyverse Shifts (GET /shifts only — no write API).
 */
export function DatosShiftDrawer(props: {
  open: boolean;
  row: ShiftRow;
  onClose: () => void;
}) {
  const { open, row, onClose } = props;
  if (!open) return null;

  const taxes = Array.isArray(row.taxes) ? row.taxes : [];
  const payments = Array.isArray(row.payments) ? row.payments : [];
  const movements = Array.isArray(row.cashMovements) ? row.cashMovements : [];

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
              Detalle del turno
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              Solo lectura · Loyverse GET /shifts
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
          <Section title="Resumen">
            <Field label="Estado" value={text(row.estado)} />
            <Field label="Tienda" value={text(row.store)} />
            <Field label="Dispositivo POS" value={text(row.posDevice)} />
            <Field label="Abierto por" value={text(row.openedBy)} />
            <Field label="Cerrado por" value={text(row.closedBy)} />
            <Field label="Apertura" value={when(row.openedAt)} />
            <Field label="Cierre" value={when(row.closedAt)} />
            <Field label="ID externo" value={text(row.externalId)} />
          </Section>

          <Section title="Caja">
            <Field label="Efectivo inicial" value={money(row.startingCash)} />
            <Field label="Pagos en efectivo" value={money(row.cashPayments)} />
            <Field label="Reembolsos en efectivo" value={money(row.cashRefunds)} />
            <Field label="Entradas (paid in)" value={money(row.paidIn)} />
            <Field label="Salidas (paid out)" value={money(row.paidOut)} />
            <Field label="Efectivo esperado" value={money(row.expectedCash)} />
            <Field label="Efectivo real" value={money(row.actualCash)} />
            <Field
              label="Descuadre"
              value={descuadreLabel(row.descuadre, row.actualCash, row.expectedCash)}
            />
          </Section>

          <Section title="Ventas">
            <Field label="Ventas brutas" value={money(row.grossSales)} />
            <Field label="Reembolsos" value={money(row.refunds)} />
            <Field label="Descuentos" value={money(row.discounts)} />
            <Field label="Ventas netas" value={money(row.netSales)} />
            <Field label="Propina" value={money(row.tip)} />
            <Field label="Recargo" value={money(row.surcharge)} />
          </Section>

          <section className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Pagos ({payments.length})
            </h3>
            {payments.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)]">Sin pagos</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {payments.map((p, i) => {
                  const item = p as Record<string, unknown>;
                  return (
                    <li
                      key={i}
                      className="rounded-md border border-[var(--border)] px-3 py-2"
                    >
                      <div className="flex justify-between gap-2">
                        <span className="truncate text-[var(--muted-foreground)]">
                          {String(item.payment_type_name ?? "Pago desconocido")}
                        </span>
                        <span className="font-medium">{money(item.money_amount)}</span>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Movimientos de caja ({movements.length})
            </h3>
            {movements.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)]">
                Sin movimientos
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {movements.map((m, i) => {
                  const item = m as Record<string, unknown>;
                  return (
                    <li
                      key={i}
                      className="rounded-md border border-[var(--border)] px-3 py-2"
                    >
                      <div className="flex justify-between gap-2">
                        <span className="font-medium">
                          {String(item.typeLabel ?? item.type ?? "—")}
                        </span>
                        <span>{money(item.money_amount)}</span>
                      </div>
                      {item.comment ? (
                        <p className="mt-1 text-[var(--muted-foreground)]">
                          {String(item.comment)}
                        </p>
                      ) : null}
                      <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                        {[
                          item.employee_name
                            ? String(item.employee_name)
                            : null,
                          when(item.created_at),
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Impuestos ({taxes.length})
            </h3>
            {taxes.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)]">
                Sin impuestos en el turno
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {taxes.map((t, i) => {
                  const item = t as Record<string, unknown>;
                  return (
                    <li
                      key={i}
                      className="flex justify-between gap-2 rounded-md border border-[var(--border)] px-3 py-2"
                    >
                      <span className="truncate text-[var(--muted-foreground)]">
                        {String(item.name ?? item.tax_id ?? "Impuesto")}
                      </span>
                      <span className="font-medium">
                        {money(item.money_amount ?? item.amount)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 py-3">
          <Button type="button" variant="outline" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </aside>
    </div>
  );
}
