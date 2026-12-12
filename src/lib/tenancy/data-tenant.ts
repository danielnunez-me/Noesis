import { isLoyversePatConfigured } from "@/lib/env";
import { LOCAL_TENANT_ID } from "@/modules/sync/ensure-local-connection";

/**
 * Resolve which tenant owns POS mirrors / chat tool reads for this runtime.
 * Demo with LOYVERSE_ACCESS_TOKEN (PAT) always uses LOCAL_TENANT_ID so tools
 * see synced items even when the Owner membership is on another tenant.
 */
export function resolveDataTenantId(sessionTenantId: string): string {
  if (isLoyversePatConfigured()) {
    return LOCAL_TENANT_ID;
  }
  return sessionTenantId;
}
