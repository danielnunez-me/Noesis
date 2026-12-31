-- Fecha del primer pago de Nómina Fija. Nunca Loyverse.
-- Las filas existentes reciben el ancla ya guardada: esa fecha es el inicio
-- del calendario que el usuario registró. No se inventan pagos anteriores.

ALTER TABLE "fixed_payroll"
  ADD COLUMN IF NOT EXISTS "first_payment_date" timestamp with time zone;--> statement-breakpoint

UPDATE "fixed_payroll"
  SET "first_payment_date" = "anchor_date"
  WHERE "first_payment_date" IS NULL;--> statement-breakpoint

ALTER TABLE "fixed_payroll"
  ALTER COLUMN "first_payment_date" SET NOT NULL;
