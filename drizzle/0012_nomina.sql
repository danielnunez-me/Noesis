-- Solo Local Nómina (payroll linked to mirrored employees; never Loyverse).

CREATE TABLE IF NOT EXISTS "payroll_runs" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "created_by_user_id" text,
  "employee_external_id" text NOT NULL,
  "employee_name" text NOT NULL,
  "period_start" timestamp with time zone NOT NULL,
  "period_end" timestamp with time zone NOT NULL,
  "base_salary" numeric(18, 4) DEFAULT '0' NOT NULL,
  "overtime_pay" numeric(18, 4) DEFAULT '0' NOT NULL,
  "commissions" numeric(18, 4) DEFAULT '0' NOT NULL,
  "bonuses" numeric(18, 4) DEFAULT '0' NOT NULL,
  "deductions" numeric(18, 4) DEFAULT '0' NOT NULL,
  "net_total" numeric(18, 4) DEFAULT '0' NOT NULL,
  "payment_method" text DEFAULT 'transferencia' NOT NULL,
  "paid_at" timestamp with time zone,
  "status" text DEFAULT 'pendiente' NOT NULL,
  "notes" text,
  "deleted_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_tenant_id_tenants_id_fk"
    FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "payroll_runs" ADD CONSTRAINT "payroll_runs_created_by_user_id_user_id_fk"
    FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "payroll_runs_tenant_period_idx"
  ON "payroll_runs" ("tenant_id","period_start","period_end");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payroll_runs_tenant_employee_idx"
  ON "payroll_runs" ("tenant_id","employee_external_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payroll_runs_tenant_status_idx"
  ON "payroll_runs" ("tenant_id","status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "payroll_runs_tenant_deleted_idx"
  ON "payroll_runs" ("tenant_id","deleted_at");
