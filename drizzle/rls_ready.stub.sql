-- RLS-ready stub (apply after Drizzle migrations create tables).
-- Enable per-table policies once tenant session GUC is wired:
--   SELECT set_config('app.tenant_id', '<id>', true);
--
-- Example policy pattern (do not enable until SET LOCAL is in place):
--
-- ALTER TABLE mirrored_receipts ENABLE ROW LEVEL SECURITY;
-- CREATE POLICY tenant_isolation ON mirrored_receipts
--   USING (tenant_id = current_setting('app.tenant_id', true));
--
-- Repeat for all tenant-scoped tables. App filters remain mandatory.

SELECT 1;
