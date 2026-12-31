-- Enrich Loyverse Back Office mirrors from real ownercab list+detail payloads.

ALTER TABLE "mirrored_bo_purchase_orders"
  ADD COLUMN IF NOT EXISTS "document_number" text,
  ADD COLUMN IF NOT EXISTS "received_total" numeric(18, 4),
  ADD COLUMN IF NOT EXISTS "received_current" numeric(18, 4),
  ADD COLUMN IF NOT EXISTS "amount_items" numeric(18, 4),
  ADD COLUMN IF NOT EXISTS "amount_landed_cost" numeric(18, 4),
  ADD COLUMN IF NOT EXISTS "expired" boolean,
  ADD COLUMN IF NOT EXISTS "completed_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "store_address" text,
  ADD COLUMN IF NOT EXISTS "store_phone" text,
  ADD COLUMN IF NOT EXISTS "merchant_name" text,
  ADD COLUMN IF NOT EXISTS "merchant_email" text,
  ADD COLUMN IF NOT EXISTS "landed_costs" jsonb DEFAULT '[]'::jsonb;

ALTER TABLE "mirrored_bo_stock_adjustments"
  ADD COLUMN IF NOT EXISTS "document_number" text,
  ADD COLUMN IF NOT EXISTS "quantity_adjusted" numeric(18, 4);

ALTER TABLE "mirrored_bo_inventory_counts"
  ADD COLUMN IF NOT EXISTS "document_number" text,
  ADD COLUMN IF NOT EXISTS "reconciled_at" timestamp with time zone;

ALTER TABLE "mirrored_bo_timecards"
  ADD COLUMN IF NOT EXISTS "event_type" text,
  ADD COLUMN IF NOT EXISTS "is_opened" boolean,
  ADD COLUMN IF NOT EXISTS "is_outside_of_range" boolean,
  ADD COLUMN IF NOT EXISTS "edited_at" timestamp with time zone;
