/**
 * Shifts + Receipts → Postgres mirrors. Resumes from watermarks once the full
 * window is stored; otherwise downloads it. Never deletes history.
 *
 *   npm run sync:history
 *   npm run sync:history -- --full
 *   npm run sync:history -- --since 2026-01-01T00:00:00.000Z --full
 *   npm run sync:history -- --resources shifts
 *   npm run sync:history -- --tenant <id> --connection <id>
 *
 * Official GET /shifts and /receipts only (cursor, limit=250, 429 pause/retry).
 */
import "dotenv/config";
import {
  ensureLocalPatConnection,
  LOCAL_CONNECTION_ID,
  LOCAL_TENANT_ID,
} from "../src/modules/sync/ensure-local-connection";
import {
  LOYVERSE_HISTORY_DEFAULT_SINCE,
  pullLoyverseHistory,
  type HistoryResource,
} from "../src/modules/sync/loyverse-history";

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  if (i === -1) return undefined;
  return process.argv[i + 1];
}

function parseResources(raw: string | undefined): HistoryResource[] | undefined {
  if (!raw) return undefined;
  const allowed = new Set<HistoryResource>(["shifts", "receipts"]);
  const list = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is HistoryResource => allowed.has(s as HistoryResource));
  return list.length ? list : undefined;
}

async function main() {
  const since = arg("--since");
  const forceFull = process.argv.includes("--full");
  const resume = !forceFull && !process.argv.includes("--no-resume");
  const resources = parseResources(arg("--resources"));
  const tenantArg = arg("--tenant");
  const connectionArg = arg("--connection");

  let tenantId = tenantArg;
  let connectionId = connectionArg;

  if (!tenantId || !connectionId) {
    const local = await ensureLocalPatConnection();
    tenantId = tenantId ?? local.tenantId;
    connectionId = connectionId ?? local.connectionId;
  }

  console.info("[sync:history] start", {
    tenantId,
    connectionId,
    since: since ?? (forceFull ? LOYVERSE_HISTORY_DEFAULT_SINCE : "(resume)"),
    resume,
    forceFull,
    resources: resources ?? ["shifts", "receipts"],
    localDefaults:
      tenantId === LOCAL_TENANT_ID && connectionId === LOCAL_CONNECTION_ID,
  });

  const result = await pullLoyverseHistory({
    tenantId,
    connectionId,
    since: since ?? undefined,
    resume,
    forceFull,
    resources,
    onProgress: (p) => {
      console.info(`[sync:history] ${p.phase}`, p.message);
    },
  });

  console.info("[sync:history] done", JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}

main().catch((err) => {
  console.error("[sync:history] fatal", err);
  process.exit(1);
});
