-- Loyverse Customers enrichment (official GET/POST /customers fields).
ALTER TABLE "mirrored_customers" ADD COLUMN IF NOT EXISTS "address" text;
ALTER TABLE "mirrored_customers" ADD COLUMN IF NOT EXISTS "city" text;
ALTER TABLE "mirrored_customers" ADD COLUMN IF NOT EXISTS "region" text;
ALTER TABLE "mirrored_customers" ADD COLUMN IF NOT EXISTS "postal_code" text;
ALTER TABLE "mirrored_customers" ADD COLUMN IF NOT EXISTS "country_code" text;
ALTER TABLE "mirrored_customers" ADD COLUMN IF NOT EXISTS "note" text;
ALTER TABLE "mirrored_customers" ADD COLUMN IF NOT EXISTS "first_visit" timestamp with time zone;
ALTER TABLE "mirrored_customers" ADD COLUMN IF NOT EXISTS "last_visit" timestamp with time zone;
ALTER TABLE "mirrored_customers" ADD COLUMN IF NOT EXISTS "permanent_deletion_at" timestamp with time zone;
