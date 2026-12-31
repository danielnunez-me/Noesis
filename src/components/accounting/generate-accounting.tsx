"use client";

import { useRef, useState } from "react";
import { Download, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  ACCOUNTING_SOURCES,
  COST_BASIS_LABELS,
  DEFAULT_COST_BASIS,
  configError,
  defaultInclude,
  type AccountingConfig,
  type CostBasis,
} from "@/modules/accounting/config";
import type { AccountingReport } from "@/modules/accounting/report";
import { AccountingNotice } from "./accounting-page";
import { ReportPreview } from "./report-preview";

const INPUT =
  "mt-1 block h-10 w-full min-w-0 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]";

const iso = (d: Date) => d.toISOString().slice(0, 10);

function presets(today: string) {
  const [y, m, d] = today.split("-").map(Number);
  const at = (yy: number, mm: number, dd: number) => iso(new Date(Date.UTC(yy, mm - 1, dd)));
  return [
    { label: "Este mes", from: at(y, m, 1), to: today },
    { label: "Mes anterior", from: at(y, m - 1, 1), to: at(y, m, 0) },
    { label: "Últimos 30 días", from: at(y, m, d - 29), to: today },
    { label: "Este año", from: at(y, 1, 1), to: today },
  ];
}

const COST_HINTS: Record<CostBasis, string> = {
  purchases: "Lo que compraste y recibiste en el período.",
  cogs: "Recomendado. El costo de los artículos que vendiste.",
};

async function post(url: string, body: unknown) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

export function GenerateAccounting({ today }: { today: string }) {
  const ranges = presets(today);
  const [config, setConfig] = useState<AccountingConfig>({
    from: ranges[0].from,
    to: ranges[0].to,
    include: defaultInclude(),
    costBasis: DEFAULT_COST_BASIS,
  });
  const [report, setReport] = useState<AccountingReport | null>(null);
  const [busy, setBusy] = useState<"generate" | "export" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const previewRef = useRef<HTMLElement>(null);

  const activeRange = ranges.find((r) => r.from === config.from && r.to === config.to);
  const both = config.include.sales && config.include.purchases;
  const key = (c: AccountingConfig) =>
    JSON.stringify([c.from, c.to, ACCOUNTING_SOURCES.map((s) => c.include[s.key]), c.include.sales && c.include.purchases ? c.costBasis : ""]);
  const stale = report != null && key(report.config) !== key(config);

  const update = (patch: Partial<AccountingConfig>) => {
    setConfig((c) => ({ ...c, ...patch }));
    setError(null);
  };

  async function generate(e: React.FormEvent) {
    e.preventDefault();
    const invalid = configError(config);
    if (invalid) {
      setError(invalid);
      return;
    }
    setBusy("generate");
    setError(null);
    setExportError(null);
    try {
      const res = await post("/api/contabilidad/reporte", config);
      const data = (await res.json().catch(() => ({}))) as { report?: AccountingReport; error?: string };
      if (!res.ok || !data.report) throw new Error(data.error ?? "No se pudo generar el reporte.");
      setReport(data.report);
      requestAnimationFrame(() => previewRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : "Error de conexión. Inténtalo de nuevo.");
    } finally {
      setBusy(null);
    }
  }

  async function exportPdf() {
    if (!report) return;
    setBusy("export");
    setExportError(null);
    try {
      const res = await post("/api/contabilidad/reporte/pdf", { ...report.config, fingerprint: report.fingerprint });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { report?: AccountingReport; error?: string };
        if (data.report) setReport(data.report);
        throw new Error(data.error ?? "No se pudo exportar el PDF.");
      }
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = `contabilidad_${report.config.from}_${report.config.to}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (err) {
      setExportError(err instanceof Error && !(err instanceof TypeError) ? err.message : "Error de conexión. Inténtalo de nuevo.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <>
      <form onSubmit={generate} noValidate className="mt-8 rounded-lg border border-[var(--border)] p-4 sm:p-6">
        <fieldset disabled={busy === "generate"} className="min-w-0">
          <legend className="font-[family-name:var(--font-display)] text-lg">Período</legend>
          <div className="mt-3 grid max-w-md grid-cols-2 gap-3">
            <label className="block min-w-0 text-sm">
              Fecha de inicio
              <input type="date" required className={INPUT} value={config.from} onChange={(e) => update({ from: e.target.value })} />
            </label>
            <label className="block min-w-0 text-sm">
              Fecha de fin
              <input type="date" required className={INPUT} value={config.to} onChange={(e) => update({ to: e.target.value })} />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Períodos rápidos">
            {ranges.map((r) => {
              const on = r === activeRange;
              return (
                <Button key={r.label} type="button" size="sm" variant={on ? "secondary" : "outline"} aria-pressed={on} onClick={() => update({ from: r.from, to: r.to })}>
                  {r.label}
                </Button>
              );
            })}
          </div>
        </fieldset>

        <fieldset disabled={busy === "generate"} className="mt-7 min-w-0">
          <legend className="font-[family-name:var(--font-display)] text-lg">Datos a incluir</legend>
          <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {ACCOUNTING_SOURCES.map((s) => {
              const on = config.include[s.key];
              return (
                <label
                  key={s.key}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 transition-colors",
                    on ? "border-[var(--brand)]/50 bg-[var(--secondary)]/40" : "border-[var(--border)] hover:bg-[var(--muted)]/40",
                  )}
                >
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
                    checked={on}
                    onChange={(e) => update({ include: { ...config.include, [s.key]: e.target.checked } })}
                  />
                  <span className="min-w-0">
                    <span className="block text-sm font-medium">{s.label}</span>
                    <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">{s.hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
        </fieldset>

        {both ? (
          <fieldset disabled={busy === "generate"} className="mt-7 min-w-0">
            <legend className="font-[family-name:var(--font-display)] text-lg">Base del costo</legend>
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">
              Solo una se resta de las ventas para no contar el costo dos veces.
            </p>
            <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {(Object.keys(COST_BASIS_LABELS) as CostBasis[]).map((b) => (
                <label
                  key={b}
                  className={cn(
                    "flex cursor-pointer items-start gap-3 rounded-md border px-3 py-2.5 transition-colors",
                    config.costBasis === b ? "border-[var(--brand)]/50 bg-[var(--secondary)]/40" : "border-[var(--border)] hover:bg-[var(--muted)]/40",
                  )}
                >
                  <input
                    type="radio"
                    name="costBasis"
                    className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
                    checked={config.costBasis === b}
                    onChange={() => update({ costBasis: b })}
                  />
                  <span>
                    <span className="block text-sm font-medium">{COST_BASIS_LABELS[b]}</span>
                    <span className="mt-0.5 block text-xs text-[var(--muted-foreground)]">{COST_HINTS[b]}</span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        ) : config.include.sales ? (
          <p className="mt-4 text-sm text-[var(--muted-foreground)]">
            Sin compras, el costo se toma del costo de lo vendido en los recibos.
          </p>
        ) : null}

        {error ? <AccountingNotice tone="error" className="mt-5">{error}</AccountingNotice> : null}

        <div className="mt-6">
          <Button type="submit" disabled={busy != null} className="w-full sm:w-auto">
            {busy === "generate" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
            {busy === "generate" ? "Generando…" : report ? "Generar de nuevo" : "Generar"}
          </Button>
        </div>
      </form>

      {report ? (
        <section ref={previewRef} aria-labelledby="vista-previa" className="mt-10 scroll-mt-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="vista-previa" className="font-[family-name:var(--font-display)] text-2xl">
              Vista previa
            </h2>
            <Button type="button" onClick={exportPdf} disabled={busy != null || stale} className="w-full sm:w-auto">
              {busy === "export" ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Download className="size-4" aria-hidden />}
              {busy === "export" ? "Exportando…" : "Exportar a PDF"}
            </Button>
          </div>
          {stale ? (
            <AccountingNotice tone="warning" className="mt-4">
              Cambiaste la configuración. Genera de nuevo para actualizar la vista previa y exportar.
            </AccountingNotice>
          ) : null}
          {exportError ? <AccountingNotice tone="error" className="mt-4">{exportError}</AccountingNotice> : null}
          <div className={cn("mt-4 transition-opacity", (stale || busy === "generate") && "opacity-60")}>
            <ReportPreview report={report} />
          </div>
        </section>
      ) : null}
    </>
  );
}
