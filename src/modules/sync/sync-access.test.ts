import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import { NextRequest } from "next/server";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import * as backofficeRoute from "@/app/api/integrations/loyverse/backoffice/sync/route";
import * as officialRoute from "@/app/api/integrations/loyverse/sync/route";
import { env } from "@/lib/env";
import { permissionsForRole } from "@/modules/rbac/permissions";
import { LOCAL_TENANT_ID } from "./ensure-local-connection";
import { legacySyncHandlers as backoffice } from "./legacy-routes/backoffice";
import { legacySyncHandlers as official } from "./legacy-routes/official";
import { withSyncAccess, type SyncSession } from "./sync-access";
import { resolveSyncConnection } from "./sync-center";

const store = globalThis as { __noesisDb?: unknown };
const saved = { ...env.loyverse };
let lookups: unknown[][];

function credentials(on: boolean) {
  env.loyverse.accessToken = on ? "test-token" : "";
  env.loyverse.email = on ? "test@example.com" : "";
  env.loyverse.password = on ? "test-password" : "";
}

beforeEach(() => {
  credentials(true);
  lookups = [];
  // Records connection lookups and finds nothing; any other use throws.
  store.__noesisDb = {
    query: {
      posConnections: {
        findFirst: async ({ where }: { where: SQL }) => {
          lookups.push(new PgDialect().sqlToQuery(where).params);
          return undefined;
        },
      },
    },
  };
});

afterEach(() => {
  Object.assign(env.loyverse, saved);
  delete store.__noesisDb;
});

const session = (roleKey: "owner" | "manager" | "cashier" | "accountant" | "custom", tenantId = "tenant_a"): SyncSession => ({
  tenantId,
  roleKey,
  permissions: permissionsForRole(roleKey),
});

const req = (method: "GET" | "POST", query = "") =>
  new NextRequest(`http://localhost/api/sync${query}`, { method });

const METHODS = ["GET", "POST"] as const;
const ROUTES = [
  ["official", officialRoute, official],
  ["backoffice", backofficeRoute, backoffice],
] as const;

for (const [name, route, make] of ROUTES) {
  test(`${name} sync route rejects anonymous requests with 401`, async () => {
    for (const configured of [true, false]) {
      credentials(configured);
      for (const m of METHODS) {
        assert.equal((await route[m](req(m))).status, 401);
        assert.equal((await make(async () => null)[m](req(m))).status, 401);
      }
    }
    assert.deepEqual(lookups, []);
  });

  test(`${name} sync route rejects roles without pos.sync with 403`, async () => {
    for (const role of ["cashier", "accountant", "custom"] as const) {
      const h = make(async () => session(role));
      for (const m of METHODS) {
        const res = await h[m](req(m));
        assert.equal(res.status, 403, role);
        assert.equal((await res.json()).session, undefined);
      }
    }
    assert.deepEqual(lookups, []);
  });

  test(`${name} sync route admits owner, manager and a custom role with pos.sync`, async () => {
    const custom: SyncSession = { tenantId: "tenant_a", roleKey: "auditor", permissions: ["pos.sync"] };
    for (const s of [session("owner"), session("manager"), custom]) {
      assert.equal((await make(async () => s).GET(req("GET"))).status, 200);
    }
  });
}

test("the tenant comes from the session, ignoring request parameters", async () => {
  credentials(false);
  const h = official(async () => session("owner", "tenant_a"));
  const res = await h.POST(req("POST", "?kind=incremental&tenantId=tenant_b&connectionId=other"));
  assert.equal(res.status, 503);
  assert.equal(lookups.length, 1);
  assert.ok(lookups[0].includes("tenant_a"));
  assert.ok(!lookups[0].includes("tenant_b"));

  credentials(true);
  const echo = withSyncAccess((_r, tenantId) => Response.json({ tenantId }), async () => session("owner"));
  assert.deepEqual(await (await echo(req("GET"))).json(), { tenantId: LOCAL_TENANT_ID });
});

test("env credentials are refused to any other tenant", async () => {
  for (const block of ["official", "history", "backoffice"] as const) {
    await assert.rejects(resolveSyncConnection("tenant_b", block), { status: 403 });
  }
  assert.deepEqual(lookups, []);
});
