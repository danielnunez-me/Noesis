/**
 * Write-back to Loyverse Back Office (edit/create) + refresh local mirror.
 */
import { and, eq } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  mirroredBoInventoryCounts,
  mirroredBoPurchaseOrders,
  mirroredBoStockAdjustments,
  mirroredBoTimecards,
} from "@/lib/db/schema";
import {
  writeBoResource,
  type BoResourceKind,
  asRecord,
  asString,
} from "@/modules/integrations/loyverse/backoffice";
import { pullLoyverseBackoffice } from "./loyverse-backoffice";

export async function writeLoyverseBackoffice(params: {
  tenantId: string;
  connectionId: string;
  kind: BoResourceKind;
  payload: Record<string, unknown>;
}): Promise<{ ok: boolean; message: string; remote?: unknown }> {
  const result = await writeBoResource(params.kind, params.payload);
  if (!result.ok) {
    return { ok: false, message: result.message, remote: result.json };
  }

  // Best-effort refresh of the affected resource family.
  const resources =
    params.kind === "timeclock"
      ? (["timeclock"] as const)
      : params.kind === "timecards"
        ? (["timecards"] as const)
        : params.kind === "purchase_orders"
          ? (["purchase_orders"] as const)
          : params.kind === "stock_adjustments"
            ? (["stock_adjustments"] as const)
            : (["inventory_counts"] as const);

  await pullLoyverseBackoffice({
    tenantId: params.tenantId,
    connectionId: params.connectionId,
    resources: [...resources],
    enrichDetails: true,
  });

  return { ok: true, message: result.message, remote: result.json };
}

/** Patch a mirrored BO row's projected fields from local edit form values. */
export async function patchLocalBoMirror(params: {
  tenantId: string;
  kind: BoResourceKind;
  externalId: string;
  patch: Record<string, unknown>;
}): Promise<void> {
  const db = getDb();
  const now = new Date();
  if (params.kind === "purchase_orders") {
    await db
      .update(mirroredBoPurchaseOrders)
      .set({
        note: asString(params.patch.note) ?? undefined,
        status: asString(params.patch.status) ?? undefined,
        updatedAt: now,
        raw: asRecord(params.patch.raw) ?? undefined,
      })
      .where(
        and(
          eq(mirroredBoPurchaseOrders.tenantId, params.tenantId),
          eq(mirroredBoPurchaseOrders.externalId, params.externalId),
        ),
      );
    return;
  }
  if (params.kind === "stock_adjustments") {
    await db
      .update(mirroredBoStockAdjustments)
      .set({
        note: asString(params.patch.note) ?? undefined,
        reason: asString(params.patch.reason) ?? undefined,
        status: asString(params.patch.status) ?? undefined,
        updatedAt: now,
        raw: asRecord(params.patch.raw) ?? undefined,
      })
      .where(
        and(
          eq(mirroredBoStockAdjustments.tenantId, params.tenantId),
          eq(mirroredBoStockAdjustments.externalId, params.externalId),
        ),
      );
    return;
  }
  if (params.kind === "inventory_counts") {
    await db
      .update(mirroredBoInventoryCounts)
      .set({
        note: asString(params.patch.note) ?? undefined,
        status: asString(params.patch.status) ?? undefined,
        updatedAt: now,
        raw: asRecord(params.patch.raw) ?? undefined,
      })
      .where(
        and(
          eq(mirroredBoInventoryCounts.tenantId, params.tenantId),
          eq(mirroredBoInventoryCounts.externalId, params.externalId),
        ),
      );
    return;
  }
  if (params.kind === "timecards" || params.kind === "timeclock") {
    await db
      .update(mirroredBoTimecards)
      .set({
        note: asString(params.patch.note) ?? undefined,
        updatedAt: now,
        raw: asRecord(params.patch.raw) ?? undefined,
      })
      .where(
        and(
          eq(mirroredBoTimecards.tenantId, params.tenantId),
          eq(mirroredBoTimecards.externalId, params.externalId),
        ),
      );
  }
}
