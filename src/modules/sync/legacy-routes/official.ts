import { NextResponse, type NextRequest } from "next/server";
import { SyncStartError, resolveSyncConnection } from "@/modules/sync/sync-center";
import { withSyncAccess, type LoadSyncSession } from "@/modules/sync/sync-access";
import {
  LOYVERSE_HISTORY_DEFAULT_SINCE,
  pullLoyverseHistory,
  type HistoryResource,
} from "@/modules/sync/loyverse-history";
import { pullLoyverseIntoMirrors } from "@/modules/sync/pull-loyverse";

type SyncKind = "backfill" | "incremental" | "historical";

function parseKind(raw: string | null): SyncKind {
  if (raw === "incremental") return "incremental";
  if (raw === "historical") return "historical";
  return "backfill";
}

function parseResources(raw: string | null): HistoryResource[] | undefined {
  if (!raw) return undefined;
  const allowed = new Set<HistoryResource>(["shifts", "receipts"]);
  const list = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is HistoryResource => allowed.has(s as HistoryResource));
  return list.length ? list : undefined;
}

/**
 * Trigger Loyverse → Postgres mirror sync.
 * Uses the PAT or the stored connection of the session tenant. Prefer inline for VM smoke;
 * queue mode dynamically imports BullMQ so Next compile stays light.
 *
 * Historical: POST ?kind=historical&since=2026-01-01T00:00:00.000Z&resources=shifts,receipts
 * Streams GET /shifts + /receipts (limit=250) with batch upserts + 429 retry.
 */
async function post(req: NextRequest, sessionTenantId: string) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("mode") ?? "inline";
  const kind = parseKind(url.searchParams.get("kind"));
  const sinceParam = url.searchParams.get("since");
  const forceFull =
    url.searchParams.get("force") === "1" ||
    url.searchParams.get("full") === "1";
  // Default resume=true for historical so re-clicks stay fluid.
  const resume =
    url.searchParams.get("resume") === "0" || forceFull ? false : true;
  const resources = parseResources(url.searchParams.get("resources"));

  try {
    const { tenantId, connectionId } = await resolveSyncConnection(sessionTenantId, "official");

    if (mode === "queue") {
      try {
        const { getSyncQueue } = await import("@/lib/queue/queues");
        const queue = getSyncQueue();
        const job = await queue.add(
          kind,
          {
            tenantId,
            connectionId,
            since: kind === "historical" ? sinceParam ?? undefined : undefined,
            resources: kind === "historical" ? resources : undefined,
            resume: kind === "historical" ? resume : undefined,
            forceFull: kind === "historical" ? forceFull : undefined,
          },
          { jobId: `loyverse-${kind}-${connectionId}-${Date.now()}` },
        );
        return NextResponse.json({
          ok: true,
          mode: "queue",
          jobId: job.id,
          tenantId,
          connectionId,
          kind,
          resume: kind === "historical" ? resume : undefined,
          forceFull: kind === "historical" ? forceFull : undefined,
          message: "Job encolado en BullMQ loyverse-sync (worker).",
        });
      } catch (err) {
        const detail = err instanceof Error ? err.message : "queue error";
        if (kind === "historical") {
          const result = await pullLoyverseHistory({
            tenantId,
            connectionId,
            since: sinceParam ?? undefined,
            resume,
            forceFull,
            resources,
          });
          return NextResponse.json({
            ok: result.ok,
            mode: "inline_fallback",
            queueError: detail,
            tenantId,
            connectionId,
            kind,
            since: result.since,
            resumed: result.resumed,
            stats: result.stats,
            message: result.message,
          });
        }
        const result = await pullLoyverseIntoMirrors({
          tenantId,
          connectionId,
          kind,
        });
        return NextResponse.json({
          ok: result.ok,
          mode: "inline_fallback",
          queueError: detail,
          tenantId,
          connectionId,
          stats: result.stats,
          message: result.message,
        });
      }
    }

    if (kind === "historical") {
      const result = await pullLoyverseHistory({
        tenantId,
        connectionId,
        since: sinceParam ?? undefined,
        resume,
        forceFull,
        resources,
      });
      return NextResponse.json({
        ok: result.ok,
        mode: "inline",
        tenantId,
        connectionId,
        kind,
        since: result.since,
        resumed: result.resumed,
        stats: result.stats,
        summary: result.summary,
        message: result.message,
      });
    }

    const result = await pullLoyverseIntoMirrors({
      tenantId,
      connectionId,
      kind,
    });
    return NextResponse.json({
      ok: result.ok,
      mode: "inline",
      tenantId,
      connectionId,
      kind,
      stats: result.stats,
      summary: result.summary,
      message: result.message,
    });
  } catch (err) {
    if (err instanceof SyncStartError) {
      return NextResponse.json({ ok: false, message: err.message }, { status: err.status });
    }
    const detail = err instanceof Error ? err.message : "sync failed";
    return NextResponse.json({ ok: false, message: detail }, { status: 502 });
  }
}

function get() {
  return NextResponse.json({
    ok: true,
    usage:
      "POST /api/integrations/loyverse/sync?mode=inline|queue&kind=backfill|incremental|historical&since=ISO&resources=shifts,receipts&resume=1|0&force=1",
    historicalDefaultSince: LOYVERSE_HISTORY_DEFAULT_SINCE,
    notes:
      "historical resumes from sync_cursors only after the full window from 2026-01-01 was downloaded. Pass force=1 to re-read that window. History is never deleted.",
  });
}

export function legacySyncHandlers(loadSession?: LoadSyncSession) {
  return {
    GET: withSyncAccess(get, loadSession),
    POST: withSyncAccess(post, loadSession),
  };
}
