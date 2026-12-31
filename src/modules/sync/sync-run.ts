import { createHash, randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { syncCursors, syncRuns } from "@/lib/db/schema";
import {
  runKind,
  type SyncBlockId,
  type SyncMode,
  type SyncProgress,
  type SyncSummary,
} from "./sync-summary";

export function stableId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

/** Readable error text; drizzle hides the Postgres cause behind the SQL. */
export function syncErrorMessage(err: unknown, fallback = "Error de sincronización"): string {
  if (!(err instanceof Error)) return fallback;
  if (err.name === "AbortError" || err.name === "TimeoutError") {
    return "Loyverse no respondió a tiempo.";
  }
  const cause = (err as { cause?: unknown }).cause;
  if (err.message.startsWith("Failed query:") && cause instanceof Error) {
    return `Error de base de datos: ${cause.message}`;
  }
  const text = cause instanceof Error && err.message === "fetch failed"
    ? `No se pudo conectar con Loyverse: ${cause.message}`
    : err.message;
  return text.length > 600 ? `${text.slice(0, 600)}…` : text;
}

export async function createSyncRun(params: {
  tenantId: string;
  connectionId: string;
  block: SyncBlockId;
  mode: SyncMode;
  background?: boolean;
}): Promise<string> {
  const id = randomUUID();
  await getDb().insert(syncRuns).values({
    id,
    tenantId: params.tenantId,
    connectionId: params.connectionId,
    kind: runKind(params.block, params.mode),
    status: "running",
    startedAt: new Date(),
    stats: { heartbeatAt: new Date().toISOString(), background: Boolean(params.background) },
  });
  return id;
}

export type SyncTracker = {
  id: string;
  progress: (p: SyncProgress, summary?: SyncSummary) => Promise<void>;
  finish: (r: {
    ok: boolean;
    stats: Record<string, number>;
    summary: SyncSummary;
    notes?: string[];
    error?: string;
  }) => Promise<void>;
};

export async function startSyncTracker(params: {
  tenantId: string;
  connectionId: string;
  block: SyncBlockId;
  mode: SyncMode;
  runId?: string;
}): Promise<SyncTracker> {
  const db = getDb();
  const id = params.runId ?? (await createSyncRun(params));
  let last = 0;
  let lastStep = -1;
  return {
    id,
    async progress(progress, summary) {
      const now = Date.now();
      if (progress.step === lastStep && now - last < 700) return;
      last = now;
      lastStep = progress.step;
      await db
        .update(syncRuns)
        .set({
          stats: {
            progress,
            summary: summary ?? null,
            heartbeatAt: new Date(now).toISOString(),
            background: Boolean(params.runId),
          },
        })
        .where(eq(syncRuns.id, id));
    },
    async finish(r) {
      await db
        .update(syncRuns)
        .set({
          status: r.ok ? "ok" : "error",
          finishedAt: new Date(),
          stats: { ...r.stats, summary: r.summary, notes: r.notes ?? [] },
          error: r.ok ? null : (r.error ?? "Error de sincronización"),
        })
        .where(eq(syncRuns.id, id));
    },
  };
}

export async function readCursor(connectionId: string, resource: string) {
  return getDb().query.syncCursors.findFirst({
    where: and(eq(syncCursors.connectionId, connectionId), eq(syncCursors.resource, resource)),
  });
}

export async function writeCursor(params: {
  tenantId: string;
  connectionId: string;
  resource: string;
  cursor: string | null;
  watermarkAt: Date | null;
}) {
  const values = {
    cursor: params.cursor,
    watermarkAt: params.watermarkAt,
    status: "idle",
    updatedAt: new Date(),
  };
  await getDb()
    .insert(syncCursors)
    .values({
      id: stableId("cursor", params.connectionId, params.resource),
      tenantId: params.tenantId,
      connectionId: params.connectionId,
      resource: params.resource,
      ...values,
    })
    .onConflictDoUpdate({
      target: [syncCursors.connectionId, syncCursors.resource],
      set: values,
    });
}
