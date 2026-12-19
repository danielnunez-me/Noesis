import {
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { tenants } from "./tenancy";

/**
 * Per-tenant POS connection. Loyverse tokens stored encrypted (AES-GCM).
 * Never expose access_token_enc / refresh_token_enc to the frontend.
 */
export const posConnections = pgTable(
  "pos_connections",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    provider: text("provider").notNull().default("loyverse"),
    merchantExternalId: text("merchant_external_id"),
    status: text("status").notNull().default("disconnected"),
    accessTokenEnc: text("access_token_enc"),
    refreshTokenEnc: text("refresh_token_enc"),
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    scopes: jsonb("scopes").$type<string[]>().default([]),
    webhookIds: jsonb("webhook_ids").$type<string[]>().default([]),
    lastSyncAt: timestamp("last_sync_at", { withTimezone: true }),
    lastError: text("last_error"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("pos_connections_tenant_provider_uidx").on(
      t.tenantId,
      t.provider,
    ),
  ],
);

export const syncCursors = pgTable(
  "sync_cursors",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    connectionId: text("connection_id")
      .notNull()
      .references(() => posConnections.id, { onDelete: "cascade" }),
    resource: text("resource").notNull(),
    cursor: text("cursor"),
    watermarkAt: timestamp("watermark_at", { withTimezone: true }),
    status: text("status").notNull().default("idle"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("sync_cursors_connection_resource_uidx").on(
      t.connectionId,
      t.resource,
    ),
  ],
);

export const syncRuns = pgTable("sync_runs", {
  id: text("id").primaryKey(),
  tenantId: text("tenant_id")
    .notNull()
    .references(() => tenants.id, { onDelete: "cascade" }),
  connectionId: text("connection_id")
    .notNull()
    .references(() => posConnections.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // backfill | incremental | historical | backoffice | reconcile | webhook
  status: text("status").notNull().default("queued"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
  stats: jsonb("stats").$type<Record<string, unknown>>().default({}),
  error: text("error"),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
