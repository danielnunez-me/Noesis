-- Pagos de Nómina generados automáticamente desde Nómina Fija y Gastos de Personal.
-- Nunca Loyverse.

-- Gastos de Personal no tenían método de pago; los pagos generados lo necesitan.
ALTER TABLE "staff_expenses"
  ADD COLUMN IF NOT EXISTS "payment_method" text DEFAULT 'transferencia' NOT NULL;--> statement-breakpoint

-- Identidad del pago generado. Un pago manual deja estas columnas en NULL.
ALTER TABLE "payroll_runs" ADD COLUMN IF NOT EXISTS "source_kind" text;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN IF NOT EXISTS "source_id" text;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN IF NOT EXISTS "occurrence_date" date;--> statement-breakpoint
ALTER TABLE "payroll_runs" ADD COLUMN IF NOT EXISTS "concept" text;--> statement-breakpoint

-- Deduplicación a nivel de base de datos. Sin filtro por deleted_at: un pago
-- generado y luego eliminado (soft-delete) sigue ocupando su ocurrencia y no
-- vuelve a crearse. Las filas manuales (source_id NULL) no entran en el índice.
CREATE UNIQUE INDEX IF NOT EXISTS "payroll_runs_generated_occurrence_uidx"
  ON "payroll_runs" ("tenant_id", "source_kind", "source_id", "occurrence_date")
  WHERE "source_id" IS NOT NULL;--> statement-breakpoint

CREATE INDEX IF NOT EXISTS "payroll_runs_tenant_source_idx"
  ON "payroll_runs" ("tenant_id", "source_kind", "source_id");
