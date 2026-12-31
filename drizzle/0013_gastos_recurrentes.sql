-- Solo Local recurring expense templates + link on expenses.

CREATE TABLE IF NOT EXISTS "gastos_recurrentes" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "created_by_user_id" text,
  "category" text DEFAULT 'general' NOT NULL,
  "concept" text NOT NULL,
  "description" text,
  "payee" text,
  "payment_method" text DEFAULT 'efectivo' NOT NULL,
  "amount" numeric(18, 4) NOT NULL,
  "frequency" text DEFAULT 'mensual' NOT NULL,
  "interval" integer DEFAULT 1 NOT NULL,
  "execution_day" integer,
  "start_date" timestamp with time zone NOT NULL,
  "end_date" timestamp with time zone,
  "active" boolean DEFAULT true NOT NULL,
  "last_generated_at" timestamp with time zone,
  "notes" text,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "gastos_recurrentes" ADD CONSTRAINT "gastos_recurrentes_tenant_id_tenants_id_fk"
    FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "gastos_recurrentes" ADD CONSTRAINT "gastos_recurrentes_created_by_user_id_user_id_fk"
    FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "gastos_recurrentes_tenant_active_idx"
  ON "gastos_recurrentes" ("tenant_id","active");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "gastos_recurrentes_tenant_deleted_idx"
  ON "gastos_recurrentes" ("tenant_id","deleted_at");--> statement-breakpoint

ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "recurring_id" text;--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "expenses" ADD CONSTRAINT "expenses_recurring_id_gastos_recurrentes_id_fk"
    FOREIGN KEY ("recurring_id") REFERENCES "public"."gastos_recurrentes"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "expenses_tenant_recurring_idx"
  ON "expenses" ("tenant_id","recurring_id");
