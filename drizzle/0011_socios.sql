-- Solo Local Socios (net-profit share partners; never Loyverse).

CREATE TABLE IF NOT EXISTS "partners" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "created_by_user_id" text,
  "full_name" text NOT NULL,
  "phone" text,
  "email" text,
  "ownership_percent" numeric(8, 4) DEFAULT '0' NOT NULL,
  "capital" numeric(18, 4),
  "joined_at" timestamp with time zone,
  "status" text DEFAULT 'activo' NOT NULL,
  "notes" text,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "partners" ADD CONSTRAINT "partners_tenant_id_tenants_id_fk"
    FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "partners" ADD CONSTRAINT "partners_created_by_user_id_user_id_fk"
    FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "partners_tenant_name_idx" ON "partners" ("tenant_id","full_name");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "partners_tenant_status_idx" ON "partners" ("tenant_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "partners_tenant_deleted_idx" ON "partners" ("tenant_id","deleted_at");
