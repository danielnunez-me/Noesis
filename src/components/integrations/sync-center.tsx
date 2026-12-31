"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BriefcaseBusiness,
  ChevronDown,
  CircleCheck,
  CircleX,
  Clock,
  Database,
  LoaderCircle,
  Receipt,
  RefreshCw,
  ShieldCheck,
  TriangleExclamationPoint,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  SYNC_BLOCKS,
  totalCounts,
  type SyncBlock,
  type SyncBlockId,
  type SyncBlockState,
  type SyncCounts,
  type SyncMode,
  type SyncOverview,
  type SyncRunView,
} from "@/modules/sync/sync-summary";

const ENDPOINT = "/api/integrations/loyverse/sync-center";
const POLL_MS = 1200;

const ICONS = { official: Database, history: Receipt, backoffice: BriefcaseBusiness };

const muted = "text-[var(--muted-foreground)]";
const warnBox =
  "rounded-md border border-amber-500/60 bg-amber-50 px-3 py-2 text-xs text-amber-950 dark:bg-amber-950/30 dark:text-amber-100";
const errorBox =
  "rounded-md border border-red-500/40 bg-red-500/5 px-3 py-2 text-sm text-red-700 dark:text-red-300";

const num = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

function formatWhen(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat("es-VE", {
    timeZone,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
  }).format(new Date(iso));
}

function formatDuration(ms: number): string {
  const s = Math.max(0, Math.round(ms / 1000));
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} min ${s % 60} s`;
}

async function readJson<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (!res.ok || !data) {
    throw new Error(data?.error ?? `El servidor respondió con un error (HTTP ${res.status}).`);
  }
  return data;
}

export function SyncCenter() {
  const [overview, setOverview] = useState<SyncOverview | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [starting, setStarting] = useState<SyncBlockId | null>(null);
  const [startError, setStartError] = useState<{ block: SyncBlockId; message: string } | null>(null);
  const [confirming, setConfirming] = useState<SyncBlock | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await readJson<SyncOverview>(await fetch(ENDPOINT, { cache: "no-store" }));
      setOverview(data);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : "No se pudo cargar el estado.");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const activeId = overview?.activeRun?.id ?? null;
  useEffect(() => {
    if (!activeId) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const tick = async () => {
      await load();
      if (!stop) timer = setTimeout(tick, POLL_MS);
    };
    timer = setTimeout(tick, POLL_MS);
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [activeId, load]);

  async function start(block: SyncBlockId, mode: SyncMode) {
    setConfirming(null);
    setStarting(block);
    setStartError(null);
    try {
      await readJson(
        await fetch(ENDPOINT, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ block, mode, confirm: mode === "full" }),
        }),
      );
    } catch (err) {
      setStartError({
        block,
        message: err instanceof Error ? err.message : "No se pudo iniciar la sincronización.",
      });
    }
    await load();
    setStarting(null);
  }

  const busy = Boolean(activeId || starting);

  return (
    <section aria-labelledby="sync-center-title" className="space-y-3">
      <div>
        <h4 id="sync-center-title" className="text-base font-medium">
          Sincronización
        </h4>
        <p className={cn("text-xs", muted)}>
          Copia tus datos de Loyverse a Noesis. Solo lee información; no modifica nada en Loyverse.
        </p>
      </div>

      {loadError ? (
        <div role="alert" className={cn(errorBox, "flex flex-wrap items-center justify-between gap-2")}>
          <span className="min-w-0 break-words">{loadError}</span>
          <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
            Reintentar
          </Button>
        </div>
      ) : null}

      {!overview && !loadError ? (
        <p className={cn("flex items-center gap-2 text-sm", muted)}>
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
          Cargando estado de sincronización…
        </p>
      ) : null}

      {overview && !overview.canSync ? (
        <p className={warnBox}>Tu rol no tiene el permiso «Sincronizar POS». Solo puedes ver el estado.</p>
      ) : null}

      {overview
        ? SYNC_BLOCKS.map((block) => (
            <SyncCard
              key={block.id}
              block={block}
              state={overview.blocks[block.id]}
              timeZone={overview.timeZone}
              disabled={busy || !overview.canSync}
              starting={starting === block.id}
              blockedByOther={busy && starting !== block.id && overview.activeRun?.block !== block.id}
              startError={startError?.block === block.id ? startError.message : null}
              onStart={() => void start(block.id, "incremental")}
              onFull={() => setConfirming(block)}
            />
          ))
        : null}

      {confirming ? (
        <ConfirmFullSync
          block={confirming}
          onCancel={() => setConfirming(null)}
          onConfirm={() => void start(confirming.id, "full")}
        />
      ) : null}
    </section>
  );
}

function SyncCard({
  block,
  state,
  timeZone,
  disabled,
  starting,
  blockedByOther,
  startError,
  onStart,
  onFull,
}: {
  block: SyncBlock;
  state: SyncBlockState;
  timeZone: string;
  disabled: boolean;
  starting: boolean;
  blockedByOther: boolean;
  startError: string | null;
  onStart: () => void;
  onFull: () => void;
}) {
  const Icon = ICONS[block.id];
  const run = state.lastRun;
  const running = run?.status === "running";
  const off = disabled || !state.available;
  const [showAll, setShowAll] = useState(false);
  const limit = 6;
  const tables = showAll ? block.tables : block.tables.slice(0, limit);
  const titleId = `sync-${block.id}-title`;

  return (
    <article
      aria-labelledby={titleId}
      aria-busy={running || starting}
      data-sync-block={block.id}
      className={cn(
        "overflow-hidden rounded-lg border",
        running ? "border-[var(--foreground)]/50" : "border-[var(--border)]",
      )}
    >
      <header className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2 border-b border-[var(--border)] bg-[var(--muted)]/30 px-3 py-3 sm:px-4">
        <div className="flex min-w-0 flex-1 basis-60 items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--background)]">
            <Icon className="size-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h5 id={titleId} className="text-sm font-semibold">
              {block.title}
            </h5>
            <p className={cn("text-xs", muted)}>{block.source}</p>
            <p className="mt-1 text-sm">{block.description}</p>
          </div>
        </div>
        <p className={cn("flex items-center gap-1.5 text-xs", muted)}>
          <Clock className="size-3.5 shrink-0" aria-hidden />
          <span>
            Última sincronización:{" "}
            <span className="font-medium text-[var(--foreground)]">
              {state.lastSuccessAt ? (
                <time dateTime={state.lastSuccessAt}>{formatWhen(state.lastSuccessAt, timeZone)}</time>
              ) : (
                "nunca"
              )}
            </span>
          </span>
        </p>
      </header>

      <div className="space-y-4 px-3 py-3 sm:px-4 sm:py-4">
        <div>
          <p className={cn("text-xs font-medium", muted)}>Tablas que actualiza</p>
          <ul className="mt-1.5 grid gap-1.5 sm:grid-cols-2 xl:grid-cols-3">
            {tables.map((t) => (
              <li key={t.key} className="min-w-0 rounded-md border border-[var(--border)] px-2 py-1.5">
                <span className="block text-xs font-medium">{t.label}</span>
                <code className={cn("block break-all font-mono text-[11px]", muted)}>{t.table}</code>
              </li>
            ))}
          </ul>
          {block.tables.length > limit ? (
            <button
              type="button"
              aria-expanded={showAll}
              onClick={() => setShowAll((v) => !v)}
              className={cn("mt-2 inline-flex items-center gap-1 text-xs underline-offset-2 hover:underline", muted)}
            >
              <ChevronDown className={cn("size-3.5 transition-transform", showAll && "rotate-180")} aria-hidden />
              {showAll ? "Ver menos" : `Ver las ${block.tables.length - limit} tablas restantes`}
            </button>
          ) : null}
        </div>

        {state.info ? (
          <p className={cn("flex items-start gap-1.5 text-xs", muted)}>
            {block.id === "history" ? <ShieldCheck className="mt-px size-3.5 shrink-0" aria-hidden /> : null}
            {state.info}
          </p>
        ) : null}
        {state.warning && !running ? <p className={warnBox}>{state.warning}</p> : null}
        {state.unavailableReason ? <p className={warnBox}>{state.unavailableReason}</p> : null}

        <div className="grid gap-3 md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
          <div className="flex flex-col items-start gap-2">
            <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-medium text-emerald-900 dark:bg-emerald-500/20 dark:text-emerald-100">
              Recomendado · uso diario
            </span>
            <Button type="button" className="w-full sm:w-auto" disabled={off} onClick={onStart}>
              {(running && run?.mode === "incremental") || starting ? (
                <LoaderCircle className="size-4 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="size-4" aria-hidden />
              )}
              {block.incrementalLabel}
            </Button>
            <p className={cn("text-xs", muted)}>{block.incrementalHint}</p>
          </div>
          <div className="flex flex-col items-start gap-2 border-t border-dashed border-[var(--border)] pt-3 md:border-l md:border-t-0 md:pl-4 md:pt-0">
            <span className={cn("text-[11px] font-medium", muted)}>Mantenimiento</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="border-amber-600/50 text-amber-800 hover:bg-amber-500/10 dark:text-amber-300"
              disabled={off}
              aria-haspopup="dialog"
              aria-label={`Re-sync completo de ${block.title}`}
              onClick={onFull}
            >
              {running && run?.mode === "full" ? (
                <LoaderCircle className="size-3.5 animate-spin" aria-hidden />
              ) : (
                <TriangleExclamationPoint className="size-3.5" aria-hidden />
              )}
              Re-sync completo
            </Button>
            <p className={cn("text-xs", muted)}>{block.fullHint}</p>
          </div>
        </div>

        {blockedByOther && state.available ? (
          <p className={cn("text-xs", muted)}>Disponible cuando termine la sincronización en curso.</p>
        ) : null}

        {startError ? (
          <p role="alert" className={cn(errorBox, "break-words")}>
            {startError}
          </p>
        ) : null}

        {running && run ? (
          <RunProgress run={run} />
        ) : starting ? (
          <p role="status" className={cn("text-sm", muted)}>
            Iniciando…
          </p>
        ) : run && (run.summary || run.status === "error") ? (
          <RunResult block={block} run={run} timeZone={timeZone} />
        ) : null}
      </div>
    </article>
  );
}

function RunProgress({ run }: { run: SyncRunView }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const p = run.progress;
  const pct = p ? Math.min(99, Math.round(((p.step + (p.fraction ?? 0)) / Math.max(1, p.steps)) * 100)) : 0;
  const totals = totalCounts(run.summary);
  return (
    <div className="space-y-2 rounded-md border border-[var(--border)] bg-[var(--muted)]/30 p-3">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span className="flex items-center gap-2 font-medium">
          <LoaderCircle className="size-4 animate-spin" aria-hidden />
          {run.mode === "full" ? "Re-sync completo en curso" : "Sincronizando"}
        </span>
        <span className={cn("text-xs tabular-nums", muted)}>
          {p ? `Paso ${p.step + 1} de ${p.steps} · ` : ""}
          {run.startedAt ? formatDuration(now - Date.parse(run.startedAt)) : ""}
        </span>
      </div>
      <div
        role="progressbar"
        aria-label="Progreso de la sincronización"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="h-2 overflow-hidden rounded-full bg-[var(--border)]"
      >
        <div
          className="h-full rounded-full bg-[var(--primary)] transition-[width] duration-500"
          style={{ width: `${Math.max(4, pct)}%` }}
        />
      </div>
      <p role="status" className="break-words text-xs">
        {p?.message ?? "Preparando…"}
      </p>
      <p className={cn("text-xs tabular-nums", muted)}>
        {num(totals.created)} creados · {num(totals.updated)} actualizados · {num(totals.skipped)} omitidos
      </p>
    </div>
  );
}

function Totals({ totals }: { totals: SyncCounts }) {
  const items = [
    ["Creados", totals.created],
    ["Actualizados", totals.updated],
    ["Omitidos", totals.skipped],
  ] as const;
  return (
    <dl className="grid grid-cols-3 gap-2">
      {items.map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-md bg-[var(--background)] px-2 py-1.5">
          <dt className={cn("truncate text-[11px]", muted)}>{label}</dt>
          <dd className="text-base font-semibold tabular-nums text-[var(--foreground)]">{num(value)}</dd>
        </div>
      ))}
    </dl>
  );
}

function RunResult({ block, run, timeZone }: { block: SyncBlock; run: SyncRunView; timeZone: string }) {
  const failed = run.status === "error";
  const totals = totalCounts(run.summary);
  const rows = block.tables.filter((t) => run.summary?.[t.key]);
  const when = run.finishedAt ?? run.startedAt;
  const kind = run.mode === "full" ? "Re-sync completo" : "Actualización";
  const duration =
    run.startedAt && run.finishedAt
      ? formatDuration(Date.parse(run.finishedAt) - Date.parse(run.startedAt))
      : null;

  return (
    <div
      role={failed ? "alert" : "status"}
      className={cn(
        "space-y-2.5 rounded-md border p-3",
        failed
          ? "border-red-500/40 bg-red-500/5"
          : "border-emerald-600/30 bg-emerald-50/70 dark:bg-emerald-500/10",
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <p
          className={cn(
            "flex items-center gap-1.5 text-sm font-medium",
            failed ? "text-red-700 dark:text-red-300" : "text-emerald-900 dark:text-emerald-100",
          )}
        >
          {failed ? <CircleX className="size-4 shrink-0" aria-hidden /> : <CircleCheck className="size-4 shrink-0" aria-hidden />}
          {kind} {failed ? (run.mode === "full" ? "fallido" : "fallida") : run.mode === "full" ? "terminado" : "terminada"}
        </p>
        <p className={cn("text-xs", muted)}>
          {when ? formatWhen(when, timeZone) : ""}
          {duration ? ` · ${duration}` : ""}
        </p>
      </div>

      {failed ? (
        <ul className="space-y-1 text-sm text-red-700 dark:text-red-300">
          {(run.error ?? "Error desconocido").split(" | ").map((e, i) => (
            <li key={i} className="break-words">
              {e}
            </li>
          ))}
        </ul>
      ) : null}

      {rows.length ? (
        <>
          {failed ? <p className={cn("text-xs", muted)}>Registros procesados antes del error:</p> : null}
          <Totals totals={totals} />
          <details className="group text-xs" open={rows.length <= 5}>
            <summary className="cursor-pointer select-none py-0.5 font-medium">Detalle por tabla</summary>
            <table className="mt-1 w-full table-fixed tabular-nums">
              <thead className={muted}>
                <tr className="text-right">
                  <th scope="col" className="w-[34%] py-1 text-left font-normal">Tabla</th>
                  <th scope="col" className="py-1 font-normal">Creados</th>
                  <th scope="col" className="py-1 font-normal">
                    <span className="sm:hidden">Actualiz.</span>
                    <span className="hidden sm:inline">Actualizados</span>
                  </th>
                  <th scope="col" className="py-1 font-normal">Omitidos</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((t) => {
                  const c = run.summary![t.key];
                  return (
                    <tr key={t.key} className="border-t border-[var(--border)] text-right">
                      <th scope="row" className="py-1 pr-1 text-left font-normal">{t.label}</th>
                      <td className="py-1">{num(c.created)}</td>
                      <td className="py-1">{num(c.updated)}</td>
                      <td className="py-1">{num(c.skipped)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </details>
        </>
      ) : null}

      {run.notes.map((n) => (
        <p key={n} className={cn("text-xs", muted)}>
          {n}
        </p>
      ))}
    </div>
  );
}

function ConfirmFullSync({
  block,
  onCancel,
  onConfirm,
}: {
  block: SyncBlock;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (d && !d.open) d.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      role="alertdialog"
      aria-labelledby="confirm-full-title"
      aria-describedby="confirm-full-desc"
      onCancel={(e) => {
        e.preventDefault();
        onCancel();
      }}
      onClick={(e) => {
        if (e.target === ref.current) onCancel();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-lg border border-[var(--border)] bg-[var(--background)] p-0 text-[var(--foreground)] shadow-xl backdrop:bg-black/50"
    >
      <div className="p-4 sm:p-5">
        <h3 id="confirm-full-title" className="flex items-start gap-2 font-[family-name:var(--font-display)] text-lg">
          <TriangleExclamationPoint className="mt-1 size-5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden />
          ¿Ejecutar re-sync completo de {block.title}?
        </h3>
        <div id="confirm-full-desc" className={cn("mt-3 space-y-2 text-sm", muted)}>
          {block.fullWarning.map((w) => (
            <p key={w}>{w}</p>
          ))}
          <p>Para el uso diario basta con «{block.incrementalLabel}».</p>
        </div>
        <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" autoFocus onClick={onCancel}>
            Cancelar
          </Button>
          <Button type="button" className="bg-amber-700 text-white hover:bg-amber-800" onClick={onConfirm}>
            Sí, ejecutar re-sync completo
          </Button>
        </div>
      </div>
    </dialog>
  );
}
