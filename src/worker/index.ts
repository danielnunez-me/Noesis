import { Worker } from "bullmq";
import {
  SYNC_QUEUE_NAME,
  type SyncJobData,
  type SyncJobName,
} from "@/lib/queue/queues";
import { getRedisConnection } from "@/lib/queue/redis";
import { processLoyverseSyncJob } from "@/modules/sync/jobs/loyverse-sync";

/**
 * BullMQ worker process (Coolify service: worker).
 * Start: `npm run worker` or Docker CMD.
 */
async function main() {
  console.info("[worker] starting Loyverse sync worker…");

  const worker = new Worker<SyncJobData, unknown, SyncJobName>(
    SYNC_QUEUE_NAME,
    async (job) => processLoyverseSyncJob(job),
    {
      connection: getRedisConnection(),
      concurrency: 2,
    },
  );

  worker.on("completed", (job, result) => {
    console.info("[worker] completed", job.id, result);
  });

  worker.on("failed", (job, err) => {
    console.error("[worker] failed", job?.id, err.message);
  });

  const shutdown = async () => {
    console.info("[worker] shutting down…");
    await worker.close();
    process.exit(0);
  };

  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("[worker] fatal", err);
  process.exit(1);
});
