import { Queue } from "bullmq";
import { getRedisConnection } from "./redis";

export const SYNC_QUEUE_NAME = "loyverse-sync";

export type SyncJobName =
  | "backfill"
  | "incremental"
  | "reconcile"
  | "webhook-event";

export type SyncJobData = {
  tenantId: string;
  connectionId: string;
  resource?: string;
  cursor?: string;
  webhookType?: string;
  payload?: unknown;
};

let _syncQueue: Queue<SyncJobData, unknown, SyncJobName> | null = null;

export function getSyncQueue() {
  if (_syncQueue) return _syncQueue;
  _syncQueue = new Queue<SyncJobData, unknown, SyncJobName>(SYNC_QUEUE_NAME, {
    connection: getRedisConnection(),
    defaultJobOptions: {
      attempts: 5,
      backoff: { type: "exponential", delay: 5000 },
      removeOnComplete: 100,
      removeOnFail: 200,
    },
  });
  return _syncQueue;
}
