-- Sugerencias que el usuario dejó sin marcar en «Extraer gastos».
-- Las notas parecidas empiezan desmarcadas en extracciones futuras. Solo Local.

CREATE TABLE IF NOT EXISTS "expense_extraction_skips" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL,
  "created_by_user_id" text,
  "signature" text NOT NULL,
  "note" text NOT NULL,
  "source_kind" text NOT NULL,
  "source_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "expense_extraction_skips" ADD CONSTRAINT "expense_extraction_skips_tenant_id_tenants_id_fk"
    FOREIGN KEY ("tenant_id") REFERENCES "public"."tenants"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

DO $$ BEGIN
  ALTER TABLE "expense_extraction_skips" ADD CONSTRAINT "expense_extraction_skips_created_by_user_id_user_id_fk"
    FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION WHEN duplicate_object THEN null;
END $$;--> statement-breakpoint

CREATE UNIQUE INDEX IF NOT EXISTS "expense_extraction_skips_tenant_signature_uidx"
  ON "expense_extraction_skips" ("tenant_id", "signature");
