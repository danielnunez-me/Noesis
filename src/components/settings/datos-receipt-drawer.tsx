"use client";

import { X } from "lucide-react";
import { Button } from "@/components/ui/button";

type ReceiptRow = Record<string, unknown>;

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
      <dd
        className="truncate text-right font-medium text-[var(--foreground)]"
        title={value}
      >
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
 * Read-only detail for Loyverse Receipts (GET /receipts).
 * Create/refund write paths exist elsewhere; Datos does not invent POS edits here.
 */
export function DatosReceiptDrawer(props: {
  open: boolean;
  row: ReceiptRow;
  onClose: () => void;
}) {
  const { open, row, onClose } = props;
  if (!open) return null;

  const payments = Array.isArray(row.payments) ? row.payments : [];
  const lines = Array.isArray(row.lineItems) ? row.lineItems : [];
  const discounts = Array.isArray(row.totalDiscounts) ? row.totalDiscounts : [];
  const taxes = Array.isArray(row.totalTaxes) ? row.totalTaxes : [];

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
              Detalle del recibo
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              Solo lectura · Loyverse GET /receipts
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
            <Field label="Número" value={text(row.receiptNumber)} />
            <Field label="Tipo" value={text(row.tipo ?? row.receiptType)} />
            <Field label="Fecha" value={when(row.receiptDate)} />
            <Field label="Tienda" value={text(row.store)} />
            <Field label="Empleado" value={text(row.employee)} />
            <Field label="Cliente" value={text(row.customer)} />
            <Field label="Dispositivo POS" value={text(row.posDevice)} />
            <Field label="Origen" value={text(row.source)} />
            <Field label="Opción de comida" value={text(row.diningOption)} />
            <Field label="Pedido" value={text(row.orderName)} />
            <Field label="Reembolso de" value={text(row.refundFor)} />
            <Field label="Cancelado" value={when(row.cancelledAt)} />
            <Field label="Nota" value={text(row.note)} />
          </Section>

          <Section title="Importes">
            <Field label="Total" value={money(row.totalMoney)} />
            <Field label="Impuestos" value={money(row.totalTax)} />
            <Field label="Descuentos" value={money(row.totalDiscount)} />
            <Field label="Propina" value={money(row.tip)} />
            <Field label="Recargo" value={money(row.surcharge)} />
            <Field label="Puntos ganados" value={money(row.pointsEarned)} />
            <Field label="Puntos descontados" value={money(row.pointsDeducted)} />
            <Field label="Saldo de puntos" value={money(row.pointsBalance)} />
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
                          {String(item.payment_type_name ?? "Pago")}
                          {item.type ? ` (${String(item.type)})` : ""}
                        </span>
                        <span className="font-medium">
                          {money(item.money_amount)}
                        </span>
                      </div>
                      {item.paid_at ? (
                        <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                          {when(item.paid_at)}
                        </p>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          <section className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Líneas ({lines.length})
            </h3>
            {lines.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)]">Sin líneas</p>
            ) : (
              <ul className="space-y-2 text-sm">
                {lines.map((l, i) => {
                  const item = l as Record<string, unknown>;
                  return (
                    <li
                      key={String(item.id ?? i)}
                      className="rounded-md border border-[var(--border)] px-3 py-2"
                    >
                      <div className="flex justify-between gap-2">
                        <span className="font-medium truncate">
                          {text(item.name)}
                        </span>
                        <span>{money(item.price)}</span>
                      </div>
                      <p className="mt-1 text-[11px] text-[var(--muted-foreground)]">
                        {[
                          item.sku ? `SKU ${String(item.sku)}` : null,
                          item.quantity != null
                            ? `Cant. ${String(item.quantity)}`
                            : null,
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
              Descuentos ({discounts.length})
            </h3>
            {discounts.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)]">
                Sin descuentos
              </p>
            ) : (
              <ul className="space-y-2 text-sm">
                {discounts.map((d, i) => {
                  const item = d as Record<string, unknown>;
                  return (
                    <li
                      key={i}
                      className="flex justify-between gap-2 rounded-md border border-[var(--border)] px-3 py-2"
                    >
                      <span className="truncate text-[var(--muted-foreground)]">
                        {String(item.name ?? item.discount_id ?? "Descuento")}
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

          <section className="space-y-2">
            <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Impuestos ({taxes.length})
            </h3>
            {taxes.length === 0 ? (
              <p className="text-sm text-[var(--muted-foreground)]">
                Sin impuestos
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
