-- Solo Local Nómina Fija + Gastos de Personal (never Loyverse).

CREATE TABLE IF NOT EXISTS "fixed_payroll" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "created_by_user_id" text,
  "employee_external_id" text NOT NULL,
  "employee_name" text NOT NULL,
  "base_salary" numeric(18, 4) NOT NULL,
  "frequency" text DEFAULT 'mensual' NOT NULL,
  "payment_method" text DEFAULT 'transferencia' NOT NULL,
  "status" text DEFAULT 'activo' NOT NULL,
  "anchor_date" timestamp with time zone NOT NULL,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "fixed_payroll" ADD CONSTRAINT "fixed_payroll_tenant_id_tenants_id_fk"
    FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "fixed_payroll" ADD CONSTRAINT "fixed_payroll_created_by_user_id_user_id_fk"
    FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "fixed_payroll_tenant_employee_idx"
  ON "fixed_payroll" ("tenant_id","employee_external_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fixed_payroll_tenant_status_idx"
  ON "fixed_payroll" ("tenant_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "fixed_payroll_tenant_deleted_idx"
  ON "fixed_payroll" ("tenant_id","deleted_at");--> statement-breakpoint

CREATE TABLE IF NOT EXISTS "staff_expenses" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "created_by_user_id" text,
  "employee_external_id" text,
  "employee_name" text,
  "category" text DEFAULT 'otros' NOT NULL,
  "concept" text NOT NULL,
  "amount" numeric(18, 4) NOT NULL,
  "frequency" text DEFAULT 'unico' NOT NULL,
  "expense_date" timestamp with time zone NOT NULL,
  "status" text DEFAULT 'pendiente' NOT NULL,
  "notes" text,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "staff_expenses" ADD CONSTRAINT "staff_expenses_tenant_id_tenants_id_fk"
    FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "staff_expenses" ADD CONSTRAINT "staff_expenses_created_by_user_id_user_id_fk"
    FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "staff_expenses_tenant_employee_idx"
  ON "staff_expenses" ("tenant_id","employee_external_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_expenses_tenant_date_idx"
  ON "staff_expenses" ("tenant_id","expense_date");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_expenses_tenant_status_idx"
  ON "staff_expenses" ("tenant_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "staff_expenses_tenant_deleted_idx"
  ON "staff_expenses" ("tenant_id","deleted_at");
