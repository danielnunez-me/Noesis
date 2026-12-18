import {
  index,
  numeric,
  pgTable,
  text,
  timestamp,
} from "drizzle-orm/pg-core";
import { tenants } from "./tenancy";
import { user } from "./auth";

/**
 * Solo Local — Socios (net-profit share partners; never synced to Loyverse).
 */
export const partners = pgTable(
  "partners",
  {
    id: text("id").primaryKey(),
    tenantId: text("tenant_id")
      .notNull()
      .references(() => tenants.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    /** Full legal / display name. */
    fullName: text("full_name").notNull(),
    phone: text("phone"),
    email: text("email"),
    /** Ownership / profit-share percent (0–100+; sum shown in UI). */
    ownershipPercent: numeric("ownership_percent", {
      precision: 8,
      scale: 4,
    })
      .notNull()
      .default("0"),
    /** Capital / investment (monetary units, not cents). */
    capital: numeric("capital", { precision: 18, scale: 4 }),
    /** Join / ingreso date (calendar day). */
    joinedAt: timestamp("joined_at", { withTimezone: true }),
    /** activo | inactivo */
    status: text("status").notNull().default("activo"),
    notes: text("notes"),
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("partners_tenant_name_idx").on(t.tenantId, t.fullName),
    index("partners_tenant_status_idx").on(t.tenantId, t.status),
    index("partners_tenant_deleted_idx").on(t.tenantId, t.deletedAt),
  ],
);
