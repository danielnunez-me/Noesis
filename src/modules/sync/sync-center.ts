import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  businesses,
  mirroredReceipts,
  mirroredShifts,
  posConnections,
  syncCursors,
  syncRuns,
} from "@/lib/db/schema";
import { isLoyverseBackofficeConfigured, isLoyversePatConfigured } from "@/lib/env";
import {
  LOCAL_TENANT_ID,
  ensureLocalBackofficeConnection,
  ensureLocalPatConnection,
} from "./ensure-local-connection";
import { pullLoyverseBackoffice } from "./loyverse-backoffice";
import { pullLoyverseHistory } from "./loyverse-history";
import { pullLoyverseIntoMirrors } from "./pull-loyverse";
import { asJson, decodeCoverage, parseDate } from "./sync-policy";
import { createSyncRun, syncErrorMessage } from "./sync-run";
import {
  SYNC_BLOCKS,
  SYNC_HISTORY_START,
  classifyRun,
  type SyncBlockId,
  type SyncBlockState,
  type SyncMode,
  type SyncOverview,
  type SyncProgress,
  type SyncRunView,
  type SyncSummary,
} from "./sync-summary";

/** Longer than the worst-case rate-limit backoff between progress writes. */
const STALE_MS = 15 * 60_000;

const store = globalThis as typeof globalThis & {
  __noesisSyncJobs?: Map<string, string>;
};
const jobs = (store.__noesisSyncJobs ??= new Map<string, string>());

type RunRow = typeof syncRuns.$inferSelect;

function toView(row: RunRow, owned: string | undefined): SyncRunView | null {
  const stats = asJson(row.stats) ?? {};
  const cls = classifyRun(row.kind, stats);
  if (!cls) return null;
  let status: SyncRunView["status"] =
    row.status === "ok" || row.status === "completed"
      ? "ok"
      : row.status === "running"
        ? "running"
        : "error";
  let error = row.error;
  if (status === "running" && owned !== row.id && jobs.get(row.tenantId) !== row.id) {
    const beat = parseDate(stats.heartbeatAt) ?? row.startedAt ?? row.createdAt;
    // Background runs live in this process; without an owner they died with it.
    if (stats.background === true || Date.now() - beat.getTime() > STALE_MS) {
      status = "error";
      error = "La sincronización se interrumpió antes de terminar. Puedes ejecutarla de nuevo.";
    }
  }
  return {
    id: row.id,
    ...cls,
    status,
    startedAt: row.startedAt?.toISOString() ?? null,
    finishedAt: row.finishedAt?.toISOString() ?? null,
    error: status === "error" ? (error ?? "Error de sincronización") : null,
    progress: status === "running" ? ((asJson(stats.progress) as SyncProgress | null) ?? null) : null,
    summary: (asJson(stats.summary) as SyncSummary | null) ?? null,
    notes: Array.isArray(stats.notes) ? stats.notes.filter((n): n is string => typeof n === "string") : [],
  };
}

async function recentRuns(tenantId: string): Promise<SyncRunView[]> {
  const owned = jobs.get(tenantId);
  const rows = await getDb()
    .select()
    .from(syncRuns)
    .where(eq(syncRuns.tenantId, tenantId))
    .orderBy(desc(syncRuns.createdAt))
    .limit(200);
  return rows.map((r) => toView(r, owned)).filter((r): r is SyncRunView => Boolean(r));
}

async function storedConnection(tenantId: string) {
  const conn = await getDb().query.posConnections.findFirst({
    where: and(eq(posConnections.tenantId, tenantId), eq(posConnections.provider, "loyverse")),
  });
  return conn?.accessTokenEnc ? conn : null;
}

async function availability(tenantId: string): Promise<Record<SyncBlockId, string | null>> {
  const api =
    isLoyversePatConfigured() || (await storedConnection(tenantId))
      ? null
      : "Falta la conexión con la API de Loyverse (LOYVERSE_ACCESS_TOKEN u OAuth).";
  return {
    official: api,
    history: api,
    backoffice: isLoyverseBackofficeConfigured()
      ? null
      : "Faltan LOYVERSE_EMAIL y LOYVERSE_PASSWORD en la configuración del servidor.",
  };
}

function safeZone(tz: string | null | undefined): string {
  try {
    if (tz) {
      new Intl.DateTimeFormat("es", { timeZone: tz });
      return tz;
    }
  } catch {
    /* fall through */
  }
  return "America/Caracas";
}

const count = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

export async function getSyncOverview(tenantId: string, canSync: boolean): Promise<SyncOverview> {
  const db = getDb();
  const [runs, missing, business, [receipts], [shifts], cursors] = await Promise.all([
    recentRuns(tenantId),
    availability(tenantId),
    db.query.businesses.findFirst({ where: eq(businesses.tenantId, tenantId) }),
    db
      .select({ n: sql<number>`count(*)::int`, first: sql<string | null>`min(${mirroredReceipts.receiptDate})` })
      .from(mirroredReceipts)
      .where(eq(mirroredReceipts.tenantId, tenantId)),
    db
      .select({ n: sql<number>`count(*)::int` })
      .from(mirroredShifts)
      .where(eq(mirroredShifts.tenantId, tenantId)),
    db
      .select({ resource: syncCursors.resource, cursor: syncCursors.cursor })
      .from(syncCursors)
      .where(and(eq(syncCursors.tenantId, tenantId), inArray(syncCursors.resource, ["shifts", "receipts"]))),
  ]);
  const timeZone = safeZone(business?.timezone);
  const fmtDay = (d: Date) =>
    new Intl.DateTimeFormat("es-VE", { timeZone, day: "2-digit", month: "2-digit", year: "numeric" }).format(d);

  const start = new Date(SYNC_HISTORY_START);
  const covered = ["shifts", "receipts"].every((r) =>
    cursors.some((c) => {
      const from = c.resource === r ? decodeCoverage(c.cursor) : null;
      return from && from <= start;
    }),
  );
  const first = receipts?.first ? new Date(receipts.first) : null;

  const blocks = {} as Record<SyncBlockId, SyncBlockState>;
  for (const { id } of SYNC_BLOCKS) {
    const mine = runs.filter((r) => r.block === id);
    const ok = mine.find((r) => r.status === "ok");
    blocks[id] = {
      available: !missing[id],
      unavailableReason: missing[id],
      lastSuccessAt: ok?.finishedAt ?? ok?.startedAt ?? null,
      lastRun: mine[0] ?? null,
      info: null,
      warning: null,
    };
  }
  blocks.history.info = `${count(shifts?.n ?? 0)} turnos y ${count(receipts?.n ?? 0)} recibos guardados${
    first ? `, desde el ${fmtDay(first)}` : ""
  }.`;
  if (!covered && !missing.history) {
    blocks.history.warning =
      "Aún no se ha verificado el historial completo desde el 01/01/2026. La próxima actualización lo descargará.";
  }
  blocks.backoffice.info = "Ponches y horas por empleado desde el 01/01/2026.";

  return {
    canSync,
    timeZone,
    activeRun: runs.find((r) => r.status === "running") ?? null,
    blocks,
  };
}

export class SyncStartError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function assertTenantAccess(tenantId: string, block: SyncBlockId) {
  if (tenantId !== LOCAL_TENANT_ID && (block === "backoffice" || isLoyversePatConfigured())) {
    throw new SyncStartError("No tienes acceso a esta conexión.", 403);
  }
}

/** Connection owned by `tenantId`; env credentials serve only the local tenant. */
export async function resolveSyncConnection(tenantId: string, block: SyncBlockId) {
  assertTenantAccess(tenantId, block);
  if (block === "backoffice") return ensureLocalBackofficeConnection();
  if (isLoyversePatConfigured()) return ensureLocalPatConnection();
  const conn = await storedConnection(tenantId);
  if (!conn) throw new SyncStartError("Falta la conexión con la API de Loyverse.", 503);
  return { tenantId, connectionId: conn.id };
}

/** Start a sync in the background; callers poll getSyncOverview. */
export async function startSync(tenantId: string, block: SyncBlockId, mode: SyncMode): Promise<string> {
  const missing = (await availability(tenantId))[block];
  if (missing) throw new SyncStartError(missing, 503);
  assertTenantAccess(tenantId, block);
  const busy = () => new SyncStartError("Ya hay una sincronización en curso. Espera a que termine.", 409);
  if (jobs.has(tenantId)) throw busy();
  jobs.set(tenantId, "starting");
  try {
    if ((await recentRuns(tenantId)).some((r) => r.status === "running")) throw busy();
    const { connectionId } = await resolveSyncConnection(tenantId, block);
    const runId = await createSyncRun({ tenantId, connectionId, block, mode, background: true });
    jobs.set(tenantId, runId);
    const full = mode === "full";
    const base = { tenantId, connectionId, runId };
    const job =
      block === "official"
        ? pullLoyverseIntoMirrors({ ...base, kind: full ? "backfill" : "incremental", includeHistory: false })
        : block === "history"
          ? pullLoyverseHistory({ ...base, forceFull: full })
          : pullLoyverseBackoffice({ ...base, forceFull: full });
    void job
      .catch(async (err) => {
        console.error("[sync]", block, syncErrorMessage(err));
        await getDb()
          .update(syncRuns)
          .set({ status: "error", finishedAt: new Date(), error: syncErrorMessage(err) })
          .where(and(eq(syncRuns.id, runId), eq(syncRuns.status, "running")));
      })
      .catch((err) => console.error("[sync]", syncErrorMessage(err)))
      .finally(() => jobs.delete(tenantId));
    return runId;
  } catch (err) {
    jobs.delete(tenantId);
    throw err;
  }
}
