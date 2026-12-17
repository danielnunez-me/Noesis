/**
 * Loyverse Back Office sync (r.loyverse.com) → Postgres mirrors.
 *
 * Requires LOYVERSE_EMAIL + LOYVERSE_PASSWORD (never logged).
 * Graceful exit when missing — do not put secrets in chat.
 *
 *   npm run sync:backoffice
 *   npm run sync:backoffice -- --resources purchase_orders,timecards
 *   npm run sync:backoffice -- --tenant <id> --connection <id>
 *   npm run sync:backoffice -- --no-enrich
 *   npm run sync:backoffice -- --full          # force full re-sync
 *   npm run sync:backoffice -- --no-resume     # ignore watermarks
 */
import "dotenv/config";
import { isLoyverseBackofficeConfigured } from "../src/lib/env";
import {
  ensureLocalBackofficeConnection,
  LOCAL_BO_CONNECTION_ID,
  LOCAL_TENANT_ID,
} from "../src/modules/sync/ensure-local-connection";
import {
  pullLoyverseBackoffice,
  type BoSyncResource,
} from "../src/modules/sync/loyverse-backoffice";

const ALL: BoSyncResource[] = [
  "purchase_orders",
  "stock_adjustments",
  "inventory_counts",
  "timecards",
  "timeclock",
];

function arg(flag: string): string | undefined {
  const i = process.argv.indexOf(flag);
  if (i === -1) return undefined;
  return process.argv[i + 1];
}

function hasFlag(flag: string): boolean {
  return process.argv.includes(flag);
}

function parseResources(raw: string | undefined): BoSyncResource[] | undefined {
  if (!raw) return undefined;
  const allowed = new Set<string>(ALL);
  const list = raw
    .split(",")
    .map((s) => s.trim())
    .filter((s): s is BoSyncResource => allowed.has(s));
  return list.length ? list : undefined;
}

async function main() {
  if (!isLoyverseBackofficeConfigured()) {
    console.error(
      "[sync:backoffice] Faltan LOYVERSE_EMAIL / LOYVERSE_PASSWORD. Configúralos en secretos del entorno Cloud Agent o .env (nunca en el chat).",
    );
    process.exit(2);
  }

  const resources = parseResources(arg("--resources"));
  const enrichDetails = !hasFlag("--no-enrich");
  const forceFull = hasFlag("--full") || hasFlag("--force");
  const resume = !forceFull && !hasFlag("--no-resume");
  const tenantArg = arg("--tenant");
  const connectionArg = arg("--connection");

  let tenantId = tenantArg;
  let connectionId = connectionArg;

  if (!tenantId || !connectionId) {
    const local = await ensureLocalBackofficeConnection();
    tenantId = tenantId ?? local.tenantId;
    connectionId = connectionId ?? local.connectionId;
  }

  console.info("[sync:backoffice] start", {
    tenantId,
    connectionId,
    resources: resources ?? ALL,
    enrichDetails,
    resume,
    forceFull,
    localDefaults:
      tenantId === LOCAL_TENANT_ID && connectionId === LOCAL_BO_CONNECTION_ID,
  });

  const result = await pullLoyverseBackoffice({
    tenantId,
    connectionId,
    resources,
    enrichDetails,
    resume,
    forceFull,
    onProgress: (p) => {
      console.info(`[sync:backoffice] ${p.phase}`, p.message);
    },
  });

  console.info("[sync:backoffice] done", JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}

main().catch((err) => {
  console.error("[sync:backoffice] fatal", err);
  process.exit(1);
});
