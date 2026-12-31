-- Loyverse Suppliers enrichment (official GET/POST /suppliers fields).
ALTER TABLE "mirrored_suppliers" ADD COLUMN IF NOT EXISTS "website" text;
ALTER TABLE "mirrored_suppliers" ADD COLUMN IF NOT EXISTS "address_1" text;
ALTER TABLE "mirrored_suppliers" ADD COLUMN IF NOT EXISTS "address_2" text;
ALTER TABLE "mirrored_suppliers" ADD COLUMN IF NOT EXISTS "city" text;
ALTER TABLE "mirrored_suppliers" ADD COLUMN IF NOT EXISTS "region" text;
ALTER TABLE "mirrored_suppliers" ADD COLUMN IF NOT EXISTS "postal_code" text;
ALTER TABLE "mirrored_suppliers" ADD COLUMN IF NOT EXISTS "country_code" text;
ALTER TABLE "mirrored_suppliers" ADD COLUMN IF NOT EXISTS "note" text;
