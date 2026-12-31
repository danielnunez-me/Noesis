/** Presentation model shared by the on-screen preview and the PDF. */
import type { AccountingResult, Bucket } from "./compute";
import { ACCOUNTING_SOURCES, COST_BASIS_LABELS, type AccountingConfig } from "./config";
import { formatCount, formatDateTime, formatDay, formatMoney, formatMonth, formatPercent } from "./format";

export type ColumnKind = "text" | "money" | "count" | "percent";
export type Cell = string | number | null;
export type ReportColumn = {
  label: string;
  kind: ColumnKind;
  width: number;
  /** On narrow screens, show this value under the first column. */
  secondary?: boolean;
};
export type ReportRow = { cells: Cell[]; style?: "subtotal" | "total" | "muted" };
export type ReportTable = {
  title?: string;
  columns: ReportColumn[];
  rows: ReportRow[];
  /** Hide the column header row (statement-style tables). */
  plain?: boolean;
  /** Long detail list; collapsible on screen. */
  detail?: boolean;
  empty?: string;
};
export type ReportSection = { id: string; title: string; note?: string; tables: ReportTable[] };
export type ReportKpi = { label: string; value: number; hint?: string; primary?: boolean };

export type AccountingReport = {
  businessName: string;
  storeNames: string[];
  config: AccountingConfig;
  periodLabel: string;
  generatedAt: string;
  generatedLabel: string;
  included: string[];
  fingerprint: string;
  result: AccountingResult;
  kpis: ReportKpi[];
  sections: ReportSection[];
  warnings: string[];
  notes: string[];
};

export function formatCell(cell: Cell, kind: ColumnKind): string {
  if (cell == null) return "";
  if (typeof cell === "string") return cell;
  if (kind === "money") return formatMoney(cell);
  if (kind === "percent") return formatPercent(cell);
  if (kind === "count") return formatCount(cell);
  return String(cell);
}

const col = (label: string, kind: ColumnKind, width: number): ReportColumn => ({ label, kind, width });
const row = (cells: Cell[], style?: ReportRow["style"]): ReportRow => (style ? { cells, style } : { cells });
const neg = (v: number) => (v === 0 ? 0 : -v);
const add = (values: number[]) => values.reduce((s, v) => s + Math.round(v * 100), 0) / 100;
const share = (v: number, total: number) => (total ? Math.round((v / total) * 10000) / 100 : null);

const MAX_DETAIL = 200;

/** Keep the first rows and fold the remainder so the table still adds up. */
function capped<T>(items: T[], max: number, amount: (t: T) => number, toRow: (t: T) => ReportRow, rest: (label: string, sum: number) => ReportRow): ReportRow[] {
  if (items.length <= max) return items.map(toRow);
  const tail = items.slice(max);
  return [...items.slice(0, max).map(toRow), rest(`Otros (${tail.length})`, add(tail.map(amount)))];
}

function bucketTable(title: string, head: string, countHead: string, buckets: Bucket[], total: number, empty: string): ReportTable {
  return {
    title,
    empty,
    columns: [col(head, "text", 5), col(countHead, "count", 1.6), col("%", "percent", 1.5), col("Monto", "money", 2.6)],
    rows: buckets.length
      ? [
          ...buckets.map((b) => row([b.label, b.count, share(b.amount, total), b.amount])),
          row(["Total", buckets.reduce((s, b) => s + b.count, 0), total ? 100 : null, total], "total"),
        ]
      : [],
  };
}

function detailTable<T extends { day: string; amount: number }>(title: string, a: string, b: string, items: T[], cells: (t: T) => [string, string], total: number): ReportTable {
  return {
    title,
    detail: true,
    columns: [col("Fecha", "text", 2), col(a, "text", 4), col(b, "text", 2.4), col("Monto", "money", 2.4)],
    rows: items.length
      ? [
          ...capped(items, MAX_DETAIL, (t) => t.amount, (t) => row([formatDay(t.day), ...cells(t), t.amount]), (l, s) => row(["", l, "", s])),
          row(["Total", "", "", total], "total"),
        ]
      : [],
  };
}

export function buildReport(args: {
  businessName: string;
  storeNames: string[];
  timeZone: string;
  config: AccountingConfig;
  result: AccountingResult;
  generatedAt: Date;
  fingerprint: string;
}): AccountingReport {
  const { config, result } = args;
  const t = result.totals;
  const inc = config.include;
  const costLabel = result.costBasis === "purchases" ? "Costo (compras del período)" : "Costo de lo vendido";
  const netLabel = t.netProfit < 0 ? "Pérdida neta" : "Utilidad neta";
  const marginHint = (m: number | null) => (m == null ? undefined : `Margen ${formatPercent(m)}`);

  const kpis: ReportKpi[] = [];
  if (inc.sales) kpis.push({ label: "Ventas netas", value: t.netSales, hint: `${formatCount(result.sales!.receipts)} ${result.sales!.receipts === 1 ? "recibo" : "recibos"}` });
  if (result.costBasis) kpis.push({ label: "Costo", value: t.cost, hint: COST_BASIS_LABELS[result.costBasis] });
  if (inc.sales) kpis.push({ label: "Utilidad bruta", value: t.grossProfit, hint: marginHint(t.grossMargin) });
  if (inc.expenses || inc.payroll || inc.staffExpenses) kpis.push({ label: "Gastos operativos", value: t.operatingExpenses, hint: "Gastos, nómina y personal" });
  kpis.push({ label: netLabel, value: t.netProfit, hint: marginHint(t.netMargin), primary: true });

  const sections: ReportSection[] = [];

  // Executive summary
  const line = (label: string, v: number, style?: ReportRow["style"]) =>
    row([label, inc.sales && t.netSales > 0 ? share(v, t.netSales) : null, v], style);
  const statement: ReportRow[] = [];
  if (inc.sales) {
    statement.push(line("Ventas brutas", t.grossSales));
    statement.push(line("Descuentos", neg(t.discounts)));
    statement.push(line("Reembolsos", neg(t.refunds)));
    statement.push(line("Ventas netas", t.netSales, "subtotal"));
  }
  if (result.costBasis) statement.push(line(costLabel, neg(t.cost)));
  if (inc.sales) statement.push(line("Utilidad bruta", t.grossProfit, "subtotal"));
  if (inc.expenses) statement.push(line("Gastos / egresos", neg(t.expenses)));
  if (inc.payroll) statement.push(line("Nómina", neg(t.payroll)));
  if (inc.staffExpenses) statement.push(line("Gastos de personal", neg(t.staffExpenses)));
  if (inc.expenses || inc.payroll || inc.staffExpenses) statement.push(line("Total gastos operativos", neg(t.operatingExpenses), "subtotal"));
  statement.push(line(netLabel, t.netProfit, "total"));
  sections.push({
    id: "resumen",
    title: "Resumen ejecutivo",
    tables: [{ columns: [col("Concepto", "text", 5), col("% de ventas", "percent", 2), col("Monto", "money", 2.6)], rows: statement }],
  });

  // Income
  if (result.sales) {
    const s = result.sales;
    const empty = "Sin ventas en este período.";
    const has = s.receipts + s.refunds > 0;
    const summary: ReportRow[] = [
      row([`Ventas brutas (${formatCount(s.receipts)} ${s.receipts === 1 ? "recibo" : "recibos"})`, t.grossSales]),
      row(["Descuentos", neg(t.discounts)]),
      row([`Reembolsos (${formatCount(s.refunds)})`, neg(t.refunds)]),
      row(["Ventas netas", t.netSales], "total"),
    ];
    if (t.taxes) summary.push(row(["Impuestos cobrados (no son ingreso)", t.taxes], "muted"));
    if (t.tips) summary.push(row(["Propinas (no son ingreso)", t.tips], "muted"));
    const withCogs = result.costBasis === "cogs";
    const periodHead = s.granularity === "day" ? "Día" : "Mes";
    sections.push({
      id: "ingresos",
      title: "Ingresos",
      tables: [
        { title: "Ventas", plain: true, empty, columns: [col("Concepto", "text", 6), col("Monto", "money", 3)], rows: has ? summary : [] },
        ...(has
          ? [
              bucketTable("Cobros por método de pago", "Método", "Recibos", s.byPayment, s.collected, empty),
              {
                title: s.granularity === "day" ? "Ventas por día" : "Ventas por mes",
                detail: true,
                columns: [
                  col(periodHead, "text", 3),
                  col("Recibos", "count", 1.6),
                  ...(withCogs ? [col("Costo", "money", 2.4)] : []),
                  col("Ventas netas", "money", 2.6),
                ],
                rows: [
                  ...s.byPeriod.map((b) =>
                    row([s.granularity === "day" ? formatDay(b.key) : formatMonth(b.key), b.count, ...(withCogs ? [b.cogs] : []), b.amount]),
                  ),
                  row(["Total", s.receipts, ...(withCogs ? [s.cogs] : []), t.netSales], "total"),
                ],
              },
            ]
          : []),
      ],
    });

    if (withCogs) {
      sections.push({
        id: "costos",
        title: "Costo de lo vendido",
        note: "Costo registrado en cada artículo vendido, menos el costo de los reembolsos.",
        tables: [
          {
            title: "Por artículo",
            empty: "Sin costos registrados en este período.",
            columns: [col("Artículo", "text", 5.5), col("%", "percent", 1.5), col("Costo", "money", 2.6)],
            rows: s.topCostItems.length
              ? [
                  ...capped(s.topCostItems, 15, (b) => b.amount, (b) => row([b.label, share(b.amount, s.cogs), b.amount]), (l, v) => row([l, share(v, s.cogs), v])),
                  row(["Total", s.cogs ? 100 : null, s.cogs], "total"),
                ]
              : [],
          },
        ],
      });
    }
  }

  if (result.purchases) {
    const p = result.purchases;
    sections.push({
      id: "compras",
      title: result.costBasis === "purchases" ? "Compras" : "Compras (informativo)",
      note:
        result.costBasis === "purchases"
          ? "Órdenes recibidas: artículos más costos adicionales."
          : "No se restan del resultado porque el costo se tomó de los recibos.",
      tables: [
        {
          title: "Por proveedor",
          empty: "Sin compras recibidas en este período.",
          columns: [col("Proveedor", "text", 4), { ...col("Artículos", "money", 2.3), secondary: true }, { ...col("Adicionales", "money", 2.3), secondary: true }, col("Total", "money", 2.4)],
          rows: p.count
            ? [
                ...p.bySupplier.map((b) => row([`${b.label} (${b.count})`, b.items, b.landed, b.amount])),
                row([`Total (${p.count})`, p.items, p.landed, p.total], "total"),
              ]
            : [],
        },
        ...(p.count ? [detailTable("Órdenes de compra", "Proveedor", "Orden", p.orders, (o) => [o.supplier, o.number], p.total)] : []),
      ],
    });
  }

  if (result.expenses) {
    const e = result.expenses;
    sections.push({
      id: "gastos",
      title: "Gastos / egresos",
      tables: [
        bucketTable("Por categoría", "Categoría", "Cant.", e.byCategory, t.expenses, "Sin gastos pagados en este período."),
        ...(e.count ? [detailTable("Detalle de gastos", "Concepto", "Categoría", e.rows, (r) => [r.concept, r.category], t.expenses)] : []),
      ],
    });
  }

  if (result.payroll) {
    const p = result.payroll;
    const extras = add(p.byEmployee.map((b) => b.extras));
    const deductions = add(p.byEmployee.map((b) => b.deductions));
    const base = add(p.byEmployee.map((b) => b.base));
    const breakdown = extras !== 0 || deductions !== 0;
    sections.push({
      id: "nomina",
      title: "Nómina",
      note: "Pagos de nómina fija y pagos manuales. Los gastos de personal van en su propia sección.",
      tables: [
        breakdown
          ? {
              title: "Por empleado",
              columns: [col("Empleado", "text", 3.6), col("Base", "money", 2.2), col("Extras", "money", 2), col("Deducc.", "money", 2), col("Neto", "money", 2.3)],
              rows: [
                ...p.byEmployee.map((b) => row([b.label, b.base, b.extras, neg(b.deductions), b.amount])),
                row(["Total", base, extras, neg(deductions), t.payroll], "total"),
              ],
            }
          : bucketTable("Por empleado", "Empleado", "Pagos", p.byEmployee, t.payroll, "Sin pagos de nómina en este período."),
        ...(p.count ? [detailTable("Detalle de pagos", "Empleado", "Concepto", p.rows, (r) => [r.employee, r.concept], t.payroll)] : []),
      ],
    });
  }

  if (result.staffExpenses) {
    const s = result.staffExpenses;
    sections.push({
      id: "personal",
      title: "Gastos de personal",
      tables: [
        bucketTable("Por categoría", "Categoría", "Pagos", s.byCategory, t.staffExpenses, "Sin gastos de personal pagados en este período."),
        ...(s.count
          ? [
              {
                title: "Por concepto",
                columns: [col("Concepto", "text", 3.4), col("Empleado", "text", 3.2), col("Pagos", "count", 1.3), col("Monto", "money", 2.4)],
                rows: [
                  ...capped(s.byConcept, MAX_DETAIL, (b) => b.amount, (b) => row([b.label, b.employee, b.count, b.amount]), (l, v) => row([l, "", null, v])),
                  row(["Total", "", s.count, t.staffExpenses], "total"),
                ],
              },
            ]
          : []),
      ],
    });
  }

  if (result.partners) {
    const p = result.partners;
    const rows = p.shares.map((s) => row([s.name, s.percent, s.amount]));
    if (rows.length) {
      if (p.unassigned > 0) rows.push(row(["Sin asignar", p.unassignedPercent, p.unassigned], "muted"));
      rows.push(row(["Total repartido", null, p.distributed], "total"));
    }
    sections.push({
      id: "socios",
      title: "Distribución entre socios",
      note: p.note ?? `Reparto sobre una utilidad neta de ${formatMoney(p.distributable)}.`,
      tables: rows.length
        ? [{ columns: [col("Socio", "text", 5), col("Participación", "percent", 2.2), col("Monto", "money", 2.6)], rows }]
        : [],
    });
  }

  return {
    businessName: args.businessName,
    storeNames: args.storeNames,
    config,
    periodLabel: `${formatDay(config.from)} al ${formatDay(config.to)}`,
    generatedAt: args.generatedAt.toISOString(),
    generatedLabel: formatDateTime(args.generatedAt, args.timeZone),
    included: ACCOUNTING_SOURCES.filter((s) => inc[s.key]).map((s) => s.label),
    fingerprint: args.fingerprint,
    result,
    kpis,
    sections,
    warnings: result.warnings,
    notes: [
      ...result.notes,
      `${result.costBasis === "cogs" ? "Solo" : "Base de caja: solo"} se cuentan gastos y pagos de nómina pagados. Se excluyen registros eliminados, recibos cancelados y gastos anulados.`,
    ],
  };
}
