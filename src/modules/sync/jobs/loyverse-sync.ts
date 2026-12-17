import type { Job } from "bullmq";
import type { SyncJobData, SyncJobName } from "@/lib/queue/queues";
import { LOYVERSE_RATE_LIMIT } from "@/modules/integrations/loyverse";
import { pullLoyverseHistory } from "@/modules/sync/loyverse-history";
import { pullLoyverseIntoMirrors } from "@/modules/sync/pull-loyverse";

/**
 * BullMQ jobs for Loyverse → Postgres mirrors.
 * Respect official rate limit: 300 req / 300s / account.
 * AI tools must read mirrors — never call Loyverse in the hot path.
 */
export async function processLoyverseSyncJob(
  job: Job<SyncJobData, unknown, SyncJobName>,
): Promise<{ ok: boolean; message: string; stats?: Record<string, number> }> {
  const { tenantId, connectionId } = job.data;

  switch (job.name) {
    case "historical": {
      console.info("[sync:historical]", {
        tenantId,
        connectionId,
        since: job.data.since,
        resources: job.data.resources,
        rateLimit: LOYVERSE_RATE_LIMIT,
      });
      const result = await pullLoyverseHistory({
        tenantId,
        connectionId,
        since: job.data.since,
        resume: job.data.resume,
        forceFull: job.data.forceFull,
        resources: job.data.resources,
        onProgress: (p) => {
          console.info(`[sync:historical] ${p.phase}`, p.message);
        },
      });
      return {
        ok: result.ok,
        message: result.message,
        stats: result.stats,
      };
    }

    case "backfill":
    case "incremental": {
      console.info(`[sync:${job.name}]`, {
        tenantId,
        connectionId,
        rateLimit: LOYVERSE_RATE_LIMIT,
      });
      const result = await pullLoyverseIntoMirrors({
        tenantId,
        connectionId,
        kind: job.name === "incremental" ? "incremental" : "backfill",
      });
      return {
        ok: result.ok,
        message: result.message,
        stats: result.stats,
      };
    }

    case "reconcile": {
      console.info("[sync:reconcile]", { tenantId, connectionId });
      const result = await pullLoyverseIntoMirrors({
        tenantId,
        connectionId,
        kind: "incremental",
      });
      return {
        ok: result.ok,
        message: `Reconcile via incremental: ${result.message}`,
        stats: result.stats,
      };
    }

    case "webhook-event": {
      console.info("[sync:webhook]", {
        tenantId,
        connectionId,
        type: job.data.webhookType,
      });
      const result = await pullLoyverseIntoMirrors({
        tenantId,
        connectionId,
        kind: "incremental",
      });
      return {
        ok: result.ok,
        message: `Webhook → incremental pull: ${result.message}`,
        stats: result.stats,
      };
    }

    default:
      return { ok: false, message: `Unknown job: ${job.name}` };
  }
}
