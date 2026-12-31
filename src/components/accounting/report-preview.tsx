import { ChevronDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/modules/accounting/format";
import { formatCell, type AccountingReport, type ReportTable } from "@/modules/accounting/report";
import { AccountingNotice } from "./accounting-page";

const NEGATIVE = "text-red-700 dark:text-red-300";

function Table({ table }: { table: ReportTable }) {
  if (!table.rows.length) {
    return <p className="mt-2 text-sm text-[var(--muted-foreground)]">{table.empty ?? "Sin datos."}</p>;
  }
  const wide = table.columns.length > 4;
  const cols = table.columns;
  // On phones, fold a third text column under the second one.
  const fold = cols.length === 4 && cols.slice(0, 3).every((c) => c.kind === "text");
  const foldCls = (j: number) => ((fold && j === 2) || cols[j].secondary ? "hidden sm:table-cell" : undefined);
  const secondary = cols.flatMap((c, j) => (c.secondary ? [j] : []));
  return (
    <div className="mt-2 overflow-x-auto">
      <table className={cn("w-full border-collapse text-xs sm:text-sm", wide && "min-w-[30rem]")}>
        {table.title ? <caption className="sr-only">{table.title}</caption> : null}
        <thead className={table.plain ? "sr-only" : undefined}>
          <tr className="border-b border-[var(--muted-foreground)]/50 text-[var(--muted-foreground)]">
            {cols.map((c, j) => (
              <th key={c.label} scope="col" className={cn("px-1.5 py-2 font-medium sm:px-3", c.kind === "text" ? "text-left" : "text-right", foldCls(j))}>
                {c.label}
                {fold && j === 1 ? <span className="sm:hidden"> / {cols[2].label}</span> : null}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {table.rows.map((r, i) => {
            const strong = r.style === "total" || r.style === "subtotal";
            const profit = /utilidad|pérdida/i.test(String(r.cells[0]));
            return (
              <tr
                key={i}
                className={cn(
                  "border-b border-[var(--border)]/60",
                  r.style === "subtotal" && "border-t border-t-[var(--muted-foreground)]/40 font-semibold",
                  r.style === "total" && "border-b-0 border-t border-t-[var(--brand)] bg-[var(--secondary)]/50 font-semibold",
                  r.style === "muted" && "text-[var(--muted-foreground)]",
                )}
              >
                {table.columns.map((c, j) => {
                  const cell = r.cells[j] ?? null;
                  const value = formatCell(cell, c.kind);
                  const short = value.length <= 12 && !value.includes(" ");
                  return (
                    <td
                      key={j}
                      className={cn(
                        "px-1.5 py-2 align-top sm:px-3",
                        c.kind === "text"
                          ? cn("text-left", short ? "whitespace-nowrap" : "[overflow-wrap:break-word]")
                          : "whitespace-nowrap text-right tabular-nums",
                        foldCls(j),
                        strong && profit && c.kind === "money" && typeof cell === "number" && cell < 0 && NEGATIVE,
                      )}
                    >
                      {value}
                      {j === 0 && secondary.length ? (
                        <span className="block font-normal text-[var(--muted-foreground)] sm:hidden">
                          {secondary.map((k) => `${cols[k].label} ${formatCell(r.cells[k] ?? null, cols[k].kind)}`).join(" · ")}
                        </span>
                      ) : null}
                      {fold && j === 1 && r.cells[2] ? (
                        <span className="block text-[var(--muted-foreground)] sm:hidden">{formatCell(r.cells[2], cols[2].kind)}</span>
                      ) : null}
                    </td>
                  );
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

export function ReportPreview({ report }: { report: AccountingReport }) {
  return (
    <article className="rounded-lg border border-[var(--border)] bg-[var(--background)] p-4 sm:p-8">
      <header className="border-b border-[var(--border)] pb-5">
        <p className="text-xs font-medium uppercase tracking-wide text-[var(--brand)]">Reporte contable</p>
        <h3 className="mt-1 break-words font-[family-name:var(--font-display)] text-2xl">{report.businessName}</h3>
        {report.storeNames.length ? (
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">Tiendas: {report.storeNames.join(", ")}</p>
        ) : null}
        <dl className="mt-3 flex flex-wrap gap-x-10 gap-y-2 text-sm">
          <div>
            <dt className="text-xs text-[var(--muted-foreground)]">Período</dt>
            <dd>{report.periodLabel}</dd>
          </div>
          <div>
            <dt className="text-xs text-[var(--muted-foreground)]">Generado</dt>
            <dd>{report.generatedLabel}</dd>
          </div>
        </dl>
      </header>

      {report.warnings.length ? (
        <AccountingNotice tone="warning" className="mt-5">
          <ul className="list-disc space-y-1 pl-4">
            {report.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </AccountingNotice>
      ) : null}

      <dl className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {report.kpis.map((k) => (
          <div
            key={k.label}
            data-kpi={k.label}
            className={cn(
              "min-w-0 rounded-md border p-3",
              k.primary ? "border-[var(--brand)] bg-[var(--secondary)]/50" : "border-[var(--border)]",
              k.primary && report.kpis.length % 2 === 1 && "col-span-2 lg:col-span-1",
            )}
          >
            <dt className="text-xs text-[var(--muted-foreground)]">{k.label}</dt>
            <dd className={cn("mt-1 text-base font-semibold tabular-nums [overflow-wrap:anywhere] sm:text-lg", k.primary && k.value < 0 && NEGATIVE)}>
              {formatMoney(k.value)}
            </dd>
            {k.hint ? <dd className="mt-0.5 text-xs text-[var(--muted-foreground)]">{k.hint}</dd> : null}
          </div>
        ))}
      </dl>

      {report.sections.map((s) => (
        <section key={s.id} data-section={s.id} aria-labelledby={`sec-${s.id}`} className="mt-9 scroll-mt-4">
          <h4 id={`sec-${s.id}`} className="border-b border-[var(--brand)]/60 pb-2 font-[family-name:var(--font-display)] text-xl text-[var(--brand)]">
            {s.title}
          </h4>
          {s.note ? <p className="mt-2 text-sm text-[var(--muted-foreground)]">{s.note}</p> : null}
          {s.tables.map((t, i) =>
            t.detail ? (
              <details key={`${report.generatedAt}-${i}`} open={t.rows.length <= 13} className="group mt-5">
                <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-sm text-sm font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)] [&::-webkit-details-marker]:hidden">
                  <ChevronDown className="size-4 -rotate-90 transition-transform group-open:rotate-0" aria-hidden />
                  {t.title}
                  <span className="font-normal text-[var(--muted-foreground)]">({t.rows.length - 1})</span>
                </summary>
                <Table table={t} />
              </details>
            ) : (
              <div key={i} className={t.title ? "mt-5" : "mt-2"}>
                {t.title ? <h5 className="text-sm font-semibold">{t.title}</h5> : null}
                <Table table={t} />
              </div>
            ),
          )}
        </section>
      ))}

      <section aria-labelledby="sec-notas" className="mt-9">
        <h4 id="sec-notas" className="text-sm font-semibold">
          Notas
        </h4>
        <ul className="mt-2 list-disc space-y-1 pl-4 text-xs text-[var(--muted-foreground)] sm:text-sm">
          {report.notes.map((n) => (
            <li key={n}>{n}</li>
          ))}
        </ul>
      </section>
    </article>
  );
}
