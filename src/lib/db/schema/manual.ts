import {
  jsonb,
  pgTable,
  text,
  timestamp,
  index,
} from "drizzle-orm/pg-core";
import { tenants } from "./tenancy";
import { user } from "./auth";

/**
 * Tenant-scoped manual data entries (not from Loyverse).
 * Used by «Datos manuales» for notes, adjustments, and offline facts.
 */
export const manualEntries = pgTable(
  "manual_entries",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    category: text("category").notNull().default("general"),
    title: text("title").notNull(),
    body: text("body"),
    meta: jsonb("meta").$type<Record<string, unknown>>().default({}),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("manual_entries_tenant_category_idx").on(t.tenantId, t.category),
  ],
);
