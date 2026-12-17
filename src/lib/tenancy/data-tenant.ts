import {
  isLoyverseBackofficeConfigured,
  isLoyversePatConfigured,
} from "@/lib/env";
import { LOCAL_TENANT_ID } from "@/modules/sync/ensure-local-connection";

/**
 * Resolve which tenant owns POS mirrors / chat tool reads for this runtime.
 * Local demo (Open API PAT and/or Back Office email/password) uses
 * LOCAL_TENANT_ID so Datos/tools see both official and BO mirrors even when
 * the Owner membership is on another bootstrap tenant. Auth clients remain
 * separate: Bearer PAT vs r.loyverse.com session.
 */
export function resolveDataTenantId(sessionTenantId: string): string {
  if (isLoyversePatConfigured() || isLoyverseBackofficeConfigured()) {
    return LOCAL_TENANT_ID;
  }
  return sessionTenantId;
}
