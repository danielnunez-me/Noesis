-- Local-only employee role + Solo Local Gastos/Egresos.

ALTER TABLE "mirrored_employees" ADD COLUMN IF NOT EXISTS "role" text;--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "expenses" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "created_by_user_id" text,
  "expense_date" timestamp with time zone NOT NULL,
  "category" text DEFAULT 'general' NOT NULL,
  "concept" text NOT NULL,
  "description" text,
  "payee" text,
  "payment_method" text DEFAULT 'efectivo' NOT NULL,
  "amount" numeric(18, 4) NOT NULL,
  "status" text DEFAULT 'pagado' NOT NULL,
  "receipt_number" text,
  "notes" text,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "expenses" ADD CONSTRAINT "expenses_tenant_id_tenants_id_fk"
    FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "expenses" ADD CONSTRAINT "expenses_created_by_user_id_user_id_fk"
    FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "expenses_tenant_date_idx" ON "expenses" ("tenant_id","expense_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expenses_tenant_category_idx" ON "expenses" ("tenant_id","category");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "expenses_tenant_deleted_idx" ON "expenses" ("tenant_id","deleted_at");
