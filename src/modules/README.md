# Modules

Modular monolith boundaries (Phase 1 scaffold):

| Module | Path | Responsibility |
| --- | --- | --- |
| tenancy | `tenancy/` | Tenant context + RLS-ready helpers |
| rbac | `rbac/` | Roles/permissions (Owner…Custom) |
| audit | `audit/` | Append audit log writer |
| pos-core | `integrations/pos-core/` | `PosConnector` contract |
| loyverse | `integrations/loyverse/` | OAuth, encrypt, official API paths |
| sync | `sync/jobs/` | BullMQ Loyverse job stubs |
| ai | `ai/` | Gemini tools (tenant-scoped placeholders) |
| accounting | `accounting/` | Contabilidad: native functions registry, report engine, PDF export (no AI) |
