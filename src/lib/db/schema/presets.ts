import {
  index,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { tenants } from "./tenancy";

/**
 * Per-tenant editable chat suggestion presets, keyed by module agent id.
 * When missing, the app falls back to MODULE_PROMPTS defaults.
 */
export const modulePromptPresets = pgTable(
  "module_prompt_presets",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    agent: text("agent").notNull(),
    prompts: jsonb("prompts").$type<string[]>().notNull().default([]),
    updatedByUserId: text("updated_by_user_id"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    uniqueIndex("module_prompt_presets_tenant_agent_uidx").on(
      t.tenantId,
      t.agent,
    ),
    index("module_prompt_presets_tenant_idx").on(t.tenantId),
  ],
);
