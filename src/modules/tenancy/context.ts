/**
 * Tenant isolation helpers (RLS-ready).
 * App code must always scope by tenant_id; RLS policies will enforce
 * `tenant_id = current_setting('app.tenant_id')` once enabled in migrations.
 */

export type TenantContext = {
  tenantId: string;
  userId: string;
  membershipId?: string;
  roleKey?: string;
};

/**
 * Placeholder for setting Postgres session GUC inside a transaction:
 *   SET LOCAL app.tenant_id = '<uuid>'
 * Wire this in getDb() transaction wrappers before enabling RLS.
 */
export function tenantSessionSql(tenantId: string): string {
  // Parameterized usage belongs in the DB layer; this documents the contract.
  return `SELECT set_config('app.tenant_id', '${tenantId.replace(/'/g, "''")}', true)`;
}

export function assertTenantScope(
  ctx: TenantContext | null | undefined,
): asserts ctx is TenantContext {
  if (!ctx?.tenantId || !ctx?.userId) {
    throw new Error("Tenant context required");
  }
}
