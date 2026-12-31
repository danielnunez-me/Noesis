-- Origen de los gastos importados con «Extraer gastos» (turnos y órdenes de compra).
-- Solo Local; nunca se escribe en Loyverse. Un gasto manual deja estas columnas en NULL.

ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "source_kind" text;--> statement-breakpoint
ALTER TABLE "expenses" ADD COLUMN IF NOT EXISTS "source_id" text;--> statement-breakpoint

-- Un mismo origen solo puede importarse una vez por tenant. Incluye las filas
-- con soft-delete: un gasto importado y luego eliminado no vuelve a aparecer.
CREATE UNIQUE INDEX IF NOT EXISTS "expenses_tenant_source_uidx"
  ON "expenses" ("tenant_id", "source_kind", "source_id")
  WHERE "source_id" IS NOT NULL;
