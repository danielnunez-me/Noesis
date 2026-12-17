import {
  isLoyverseBackofficeConfigured,
  isLoyversePatConfigured,
} from "@/lib/env";
import { LOCAL_TENANT_ID } from "@/modules/sync/ensure-local-connection";

/**
 * Resolve which tenant owns POS mirrors / chat tool reads for this runtime.
 * Local demo (PAT and/or Back Office email/password) uses LOCAL_TENANT_ID so
 * Datos/tools see synced mirrors even when the Owner membership is on another
 * bootstrap tenant.
 */
export function resolveDataTenantId(sessionTenantId: string): string {
  if (isLoyversePatConfigured() || isLoyverseBackofficeConfigured()) {
    return LOCAL_TENANT_ID;
  }
  return sessionTenantId;
}
