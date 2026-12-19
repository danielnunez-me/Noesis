-- Loyverse Back Office mirrors (r.loyverse.com /data/ownercab/*)

CREATE TABLE IF NOT EXISTS "mirrored_bo_purchase_orders" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "connection_id" text NOT NULL REFERENCES "pos_connections"("id") ON DELETE cascade,
  "external_id" text NOT NULL,
  "status" text,
  "store_external_id" text,
  "store_name" text,
  "note" text,
  "document_date" timestamp with time zone,
  "supplier_external_id" text,
  "supplier_name" text,
  "expected_at" timestamp with time zone,
  "total_amount" numeric(18, 4),
  "lines" jsonb DEFAULT '[]'::jsonb,
  "raw" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "mirrored_bo_po_tenant_ext_uidx"
  ON "mirrored_bo_purchase_orders" ("tenant_id", "external_id");

CREATE TABLE IF NOT EXISTS "mirrored_bo_stock_adjustments" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "connection_id" text NOT NULL REFERENCES "pos_connections"("id") ON DELETE cascade,
  "external_id" text NOT NULL,
  "status" text,
  "store_external_id" text,
  "store_name" text,
  "note" text,
  "document_date" timestamp with time zone,
  "reason" text,
  "employee_external_id" text,
  "employee_name" text,
  "lines" jsonb DEFAULT '[]'::jsonb,
  "raw" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "mirrored_bo_adj_tenant_ext_uidx"
  ON "mirrored_bo_stock_adjustments" ("tenant_id", "external_id");

CREATE TABLE IF NOT EXISTS "mirrored_bo_inventory_counts" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "connection_id" text NOT NULL REFERENCES "pos_connections"("id") ON DELETE cascade,
  "external_id" text NOT NULL,
  "status" text,
  "store_external_id" text,
  "store_name" text,
  "note" text,
  "document_date" timestamp with time zone,
  "count_type" text,
  "employee_external_id" text,
  "employee_name" text,
  "lines" jsonb DEFAULT '[]'::jsonb,
  "raw" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "mirrored_bo_count_tenant_ext_uidx"
  ON "mirrored_bo_inventory_counts" ("tenant_id", "external_id");

CREATE TABLE IF NOT EXISTS "mirrored_bo_timecards" (
  "id" text PRIMARY KEY NOT NULL,
  "tenant_id" text NOT NULL REFERENCES "tenants"("id") ON DELETE cascade,
  "connection_id" text NOT NULL REFERENCES "pos_connections"("id") ON DELETE cascade,
  "external_id" text NOT NULL,
  "kind" text DEFAULT 'timecard' NOT NULL,
  "employee_external_id" text,
  "employee_name" text,
  "store_external_id" text,
  "store_name" text,
  "clock_in_at" timestamp with time zone,
  "clock_out_at" timestamp with time zone,
  "duration_hours" numeric(18, 4),
  "note" text,
  "raw" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS "mirrored_bo_timecard_tenant_ext_kind_uidx"
  ON "mirrored_bo_timecards" ("tenant_id", "external_id", "kind");
