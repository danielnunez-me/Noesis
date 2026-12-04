import type { Job } from "bullmq";
import type { SyncJobData, SyncJobName } from "@/lib/queue/queues";
import { LOYVERSE_RATE_LIMIT } from "@/modules/integrations/loyverse";

/**
 * BullMQ job stubs for Loyverse sync.
 * Respect official rate limit: 300 req / 300s / account.
 * AI tools should read mirrors — not call Loyverse hot.
 */
export async function processLoyverseSyncJob(
  job: Job<SyncJobData, unknown, SyncJobName>,
): Promise<{ ok: boolean; message: string }> {
  const { tenantId, connectionId, resource } = job.data;

  switch (job.name) {
    case "backfill":
      // Order (planned): merchant → stores → catalog → inventory → receipts
      console.info("[sync:backfill]", {
        tenantId,
        connectionId,
        resource,
        rateLimit: LOYVERSE_RATE_LIMIT,
      });
      return {
        ok: true,
        message:
          "Backfill stub — connect Loyverse and implement cursor pagination against official endpoints.",
      };

    case "incremental":
      console.info("[sync:incremental]", { tenantId, connectionId, resource });
      return {
        ok: true,
        message: "Incremental sync stub — use updated_at_min watermarks.",
      };

    case "reconcile":
      console.info("[sync:reconcile]", { tenantId, connectionId });
      return {
        ok: true,
        message: "Daily reconcile stub — close webhook gaps via updated_at filters.",
      };

    case "webhook-event":
      console.info("[sync:webhook]", {
        tenantId,
        connectionId,
        type: job.data.webhookType,
      });
      return {
        ok: true,
        message: "Webhook event stub — enqueue targeted pull/upsert.",
      };

    default:
      return { ok: false, message: `Unknown job: ${job.name}` };
  }
}
