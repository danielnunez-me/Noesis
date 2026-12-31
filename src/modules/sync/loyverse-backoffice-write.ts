/**
 * Write-back to Loyverse Back Office (edit/create) + refresh local mirror.
 * Purchase orders are local-only: no Loyverse edit/delete (POS rules).
 */
import { createHash, randomUUID } from "node:crypto";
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
  asArray,
  asNumber,
  asRecord,
  asString,
  normalizeLandedCost,
  normalizePoLine,
  normalizeAdjLine,
  normalizeCountLine,
  sumNormalizedLineAmounts,
  boMoneyStr,
  boQtyStr,
} from "@/modules/integrations/loyverse/backoffice";
import { pullLoyverseBackoffice } from "./loyverse-backoffice";

const LOCAL_BO_KINDS = new Set<BoResourceKind>([
  "purchase_orders",
  "stock_adjustments",
  "inventory_counts",
]);

function stableId(...parts: string[]): string {
  return createHash("sha256").update(parts.join("|")).digest("hex").slice(0, 32);
}

const CANCEL_STATUSES = new Set([
  "CANCELED",
  "CANCELLED",
  "CANCEL",
  "ANULADA",
  "ANULADO",
]);

function isCancelStatus(status: string | null | undefined): boolean {
  if (!status) return false;
  return CANCEL_STATUSES.has(status.trim().toUpperCase());
}

function poHasReceived(row: {
  status?: string | null;
  receivedCurrent?: string | null;
  receivedTotal?: string | null;
}): boolean {
  const st = (row.status ?? "").toUpperCase();
  if (st === "RECEIVED" || st === "CLOSED" || st === "PARTIAL") return true;
  const cur = Number(row.receivedCurrent ?? 0);
  const tot = Number(row.receivedTotal ?? 0);
  return (Number.isFinite(cur) && cur > 0) || (Number.isFinite(tot) && tot > 0);
}

/**
 * Local-only purchase order upsert (create/edit). Never calls Loyverse.
 * Status rules: cancel only when nothing has been received yet.
 */
export async function upsertLocalPurchaseOrder(params: {
  tenantId: string;
  connectionId: string;
  payload: Record<string, unknown>;
}): Promise<{ ok: boolean; message: string; externalId: string }> {
  const db = getDb();
  const now = new Date();
  const payload = params.payload;
  const externalId =
    asString(payload.id) ??
    asString(payload.externalId) ??
    (asNumber(payload.id) != null ? String(payload.id) : null) ??
    `local_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

  const existing = await db.query.mirroredBoPurchaseOrders.findFirst({
    where: and(
      eq(mirroredBoPurchaseOrders.tenantId, params.tenantId),
      eq(mirroredBoPurchaseOrders.externalId, externalId),
    ),
  });

  const nextStatus =
    asString(payload.status) ??
    asString(payload.state) ??
    asString(payload.estado) ??
    existing?.status ??
    "OPEN";

  if (existing && isCancelStatus(nextStatus) && poHasReceived(existing)) {
    return {
      ok: false,
      message:
        "No se puede cancelar una orden ya recibida (regla POS). Solo crear, recibir o cancelar si aún no hay recepción.",
      externalId,
    };
  }

  const rawLines = asArray(payload.lines ?? payload.items)
    .map((x) => asRecord(x))
    .filter((x): x is Record<string, unknown> => Boolean(x))
    .map((ln) => normalizePoLine(ln));
  const rawLanded = asArray(payload.landedCosts)
    .map((x) => asRecord(x))
    .filter((x): x is Record<string, unknown> => Boolean(x))
    .map((lc) => normalizeLandedCost(lc));

  const lines = rawLines.length
    ? rawLines
    : ((existing?.lines as Record<string, unknown>[]) ?? []);
  const landedCosts = rawLanded.length
    ? rawLanded
    : ((existing?.landedCosts as Record<string, unknown>[]) ?? []);

  // Local form values are already in monetary units; only convert when
  // payload is stamped as raw ownercab cents (`__boCents`).
  const fromCents =
    payload.__boCents === true || payload.__boMilli === true;
  const totalAmount = fromCents
    ? (boMoneyStr(payload.total) ??
      boMoneyStr(payload.totalAmount) ??
      boMoneyStr(payload.amount) ??
      existing?.totalAmount ??
      null)
    : (asString(payload.totalAmount) ??
      asString(payload.total) ??
      asString(payload.amount) ??
      existing?.totalAmount ??
      null);

  const values = {
    documentNumber:
      asString(payload.order) ??
      asString(payload.number) ??
      asString(payload.numero) ??
      existing?.documentNumber ??
      null,
    status: nextStatus,
    storeExternalId:
      asString(payload.storeId) ??
      asString(payload.outletId) ??
      existing?.storeExternalId ??
      null,
    storeName:
      asString(payload.store) ??
      asString(payload.storeName) ??
      asString(payload.tienda) ??
      existing?.storeName ??
      null,
    storeAddress:
      asString(payload.storeAddress) ?? existing?.storeAddress ?? null,
    storePhone: asString(payload.storePhone) ?? existing?.storePhone ?? null,
    note:
      asString(payload.comment) ??
      asString(payload.notes) ??
      asString(payload.note) ??
      asString(payload.nota) ??
      existing?.note ??
      null,
    documentDate: existing?.documentDate ?? now,
    supplierExternalId:
      asString(payload.supplierId) ?? existing?.supplierExternalId ?? null,
    supplierName:
      asString(payload.supplierName) ??
      asString(payload.supplier) ??
      asString(payload.proveedor) ??
      existing?.supplierName ??
      null,
    expectedAt: existing?.expectedAt ?? null,
    completedAt: existing?.completedAt ?? null,
    totalAmount,
    receivedTotal: fromCents
      ? (boQtyStr(payload.receivedTotal) ?? existing?.receivedTotal ?? null)
      : (asString(payload.receivedTotal) ?? existing?.receivedTotal ?? null),
    receivedCurrent: fromCents
      ? (boQtyStr(payload.receivedCurrent) ?? existing?.receivedCurrent ?? null)
      : (asString(payload.receivedCurrent) ??
        existing?.receivedCurrent ??
        null),
    amountItems: fromCents
      ? (boMoneyStr(payload.amountItems) ?? existing?.amountItems ?? null)
      : (asString(payload.amountItems) ?? existing?.amountItems ?? null),
    amountLandedCost: fromCents
      ? (boMoneyStr(payload.amountLandedCost) ??
        existing?.amountLandedCost ??
        null)
      : (asString(payload.amountLandedCost) ??
        existing?.amountLandedCost ??
        null),
    expired:
      typeof payload.expired === "boolean"
        ? payload.expired
        : (existing?.expired ?? null),
    merchantName:
      asString(payload.merchantName) ?? existing?.merchantName ?? null,
    merchantEmail:
      asString(payload.merchantEmail) ?? existing?.merchantEmail ?? null,
    landedCosts,
    lines,
    raw: {
      ...(asRecord(existing?.raw) ?? {}),
      ...payload,
      id: externalId,
      __localOnly: true,
    },
    connectionId: params.connectionId,
    updatedAt: now,
  };

  if (!existing) {
    await db.insert(mirroredBoPurchaseOrders).values({
      id: stableId("bo_po", params.tenantId, externalId),
      tenantId: params.tenantId,
      externalId,
      createdAt: now,
      ...values,
    });
    return {
      ok: true,
      message: "Orden de compra creada solo en Postgres (local).",
      externalId,
    };
  }

  await db
    .update(mirroredBoPurchaseOrders)
    .set(values)
    .where(eq(mirroredBoPurchaseOrders.id, existing.id));

  return {
    ok: true,
    message: "Orden de compra actualizada solo en Postgres (local).",
    externalId,
  };
}

/** Hard-delete local PO mirror. Never calls Loyverse. */
export async function deleteLocalPurchaseOrder(params: {
  tenantId: string;
  externalId: string;
}): Promise<{ ok: boolean; message: string }> {
  const db = getDb();
  const existing = await db.query.mirroredBoPurchaseOrders.findFirst({
    where: and(
      eq(mirroredBoPurchaseOrders.tenantId, params.tenantId),
      eq(mirroredBoPurchaseOrders.externalId, params.externalId),
    ),
  });
  if (!existing) {
    return { ok: false, message: "Orden no encontrada" };
  }
  if (poHasReceived(existing) && !isCancelStatus(existing.status)) {
    // Still allow local delete of mirror (Datos cleanup); warn via message.
  }
  await db
    .delete(mirroredBoPurchaseOrders)
    .where(eq(mirroredBoPurchaseOrders.id, existing.id));
  return {
    ok: true,
    message: "Orden eliminada solo en Postgres (local). Loyverse no cambia.",
  };
}

/**
 * Local-only stock adjustment upsert. Never calls Loyverse.
 * POS: adjustments are final once created — local note/motivo edits only;
 * no remote edit/delete.
 */
export async function upsertLocalStockAdjustment(params: {
  tenantId: string;
  connectionId: string;
  payload: Record<string, unknown>;
}): Promise<{ ok: boolean; message: string; externalId: string }> {
  const db = getDb();
  const now = new Date();
  const payload = params.payload;
  const externalId =
    asString(payload.id) ??
    asString(payload.externalId) ??
    (asNumber(payload.id) != null ? String(payload.id) : null) ??
    `local_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

  const existing = await db.query.mirroredBoStockAdjustments.findFirst({
    where: and(
      eq(mirroredBoStockAdjustments.tenantId, params.tenantId),
      eq(mirroredBoStockAdjustments.externalId, externalId),
    ),
  });

  const rawLines = asArray(payload.lines ?? payload.items)
    .map((x) => asRecord(x))
    .filter((x): x is Record<string, unknown> => Boolean(x))
    .map((ln) => normalizeAdjLine(ln));
  const lines = rawLines.length
    ? rawLines
    : ((existing?.lines as Record<string, unknown>[]) ?? []);
  const sum = sumNormalizedLineAmounts(lines);

  const values = {
    documentNumber:
      asString(payload.number) ??
      asString(payload.numero) ??
      existing?.documentNumber ??
      null,
    status:
      asString(payload.status) ??
      asString(payload.estado) ??
      existing?.status ??
      null,
    storeName:
      asString(payload.outlet) ??
      asString(payload.storeName) ??
      asString(payload.tienda) ??
      existing?.storeName ??
      null,
    note:
      asString(payload.comment) ??
      asString(payload.notes) ??
      asString(payload.note) ??
      asString(payload.nota) ??
      existing?.note ??
      null,
    documentDate: existing?.documentDate ?? now,
    reason:
      asString(payload.reason) ??
      asString(payload.motivo) ??
      existing?.reason ??
      null,
    quantityAdjusted:
      asString(payload.quantityAdjusted) ??
      asString(payload.cantidad) ??
      existing?.quantityAdjusted ??
      null,
    totalAmount:
      asString(payload.totalAmount) ??
      asString(payload.total) ??
      (sum == null ? null : String(sum)) ??
      existing?.totalAmount ??
      null,
    employeeName:
      asString(payload.employeeName) ??
      asString(payload.empleado) ??
      existing?.employeeName ??
      null,
    lines,
    raw: {
      ...(asRecord(existing?.raw) ?? {}),
      ...payload,
      id: externalId,
      __localOnly: true,
    },
    connectionId: params.connectionId,
    updatedAt: now,
  };

  if (!existing) {
    await db.insert(mirroredBoStockAdjustments).values({
      id: stableId("bo_adj", params.tenantId, externalId),
      tenantId: params.tenantId,
      externalId,
      createdAt: now,
      ...values,
    });
    return {
      ok: true,
      message: "Ajuste creado solo en Postgres (local).",
      externalId,
    };
  }

  await db
    .update(mirroredBoStockAdjustments)
    .set(values)
    .where(eq(mirroredBoStockAdjustments.id, existing.id));
  return {
    ok: true,
    message: "Ajuste actualizado solo en Postgres (local).",
    externalId,
  };
}

export async function deleteLocalStockAdjustment(params: {
  tenantId: string;
  externalId: string;
}): Promise<{ ok: boolean; message: string }> {
  const db = getDb();
  const existing = await db.query.mirroredBoStockAdjustments.findFirst({
    where: and(
      eq(mirroredBoStockAdjustments.tenantId, params.tenantId),
      eq(mirroredBoStockAdjustments.externalId, params.externalId),
    ),
  });
  if (!existing) return { ok: false, message: "Ajuste no encontrado" };
  await db
    .delete(mirroredBoStockAdjustments)
    .where(eq(mirroredBoStockAdjustments.id, existing.id));
  return {
    ok: true,
    message: "Ajuste eliminado solo en Postgres (local). Loyverse no cambia.",
  };
}

/**
 * Local-only inventory count upsert. Never calls Loyverse.
 * POS: completed/reconciled counts are not reopened remotely.
 */
export async function upsertLocalInventoryCount(params: {
  tenantId: string;
  connectionId: string;
  payload: Record<string, unknown>;
}): Promise<{ ok: boolean; message: string; externalId: string }> {
  const db = getDb();
  const now = new Date();
  const payload = params.payload;
  const externalId =
    asString(payload.id) ??
    asString(payload.externalId) ??
    (asNumber(payload.id) != null ? String(payload.id) : null) ??
    `local_${randomUUID().replace(/-/g, "").slice(0, 16)}`;

  const existing = await db.query.mirroredBoInventoryCounts.findFirst({
    where: and(
      eq(mirroredBoInventoryCounts.tenantId, params.tenantId),
      eq(mirroredBoInventoryCounts.externalId, externalId),
    ),
  });

  const nextStatus =
    asString(payload.status) ??
    asString(payload.estado) ??
    existing?.status ??
    "IN_PROGRESS";

  if (
    existing &&
    (existing.status ?? "").toUpperCase() === "COMPLETED" &&
    nextStatus.toUpperCase() !== "COMPLETED"
  ) {
    return {
      ok: false,
      message:
        "No se puede reabrir un recuento COMPLETED (regla POS). Solo edición local de nota en completados.",
      externalId,
    };
  }

  const rawLines = asArray(payload.lines ?? payload.items)
    .map((x) => asRecord(x))
    .filter((x): x is Record<string, unknown> => Boolean(x))
    .map((ln) => normalizeCountLine(ln));
  const lines = rawLines.length
    ? rawLines
    : ((existing?.lines as Record<string, unknown>[]) ?? []);
  const sum = sumNormalizedLineAmounts(lines);

  const values = {
    documentNumber:
      asString(payload.code) ??
      asString(payload.number) ??
      asString(payload.numero) ??
      existing?.documentNumber ??
      null,
    status: nextStatus,
    storeName:
      asString(payload.outletName) ??
      asString(payload.storeName) ??
      asString(payload.tienda) ??
      existing?.storeName ??
      null,
    note:
      asString(payload.comment) ??
      asString(payload.notes) ??
      asString(payload.note) ??
      asString(payload.nota) ??
      existing?.note ??
      null,
    documentDate: existing?.documentDate ?? now,
    reconciledAt: existing?.reconciledAt ?? null,
    countType:
      asString(payload.type) ??
      asString(payload.countType) ??
      asString(payload.tipo) ??
      existing?.countType ??
      null,
    totalAmount:
      asString(payload.totalAmount) ??
      asString(payload.total) ??
      (sum == null ? null : String(sum)) ??
      existing?.totalAmount ??
      null,
    employeeName:
      asString(payload.merchantName) ??
      asString(payload.employeeName) ??
      asString(payload.empleado) ??
      existing?.employeeName ??
      null,
    lines,
    raw: {
      ...(asRecord(existing?.raw) ?? {}),
      ...payload,
      id: externalId,
      __localOnly: true,
    },
    connectionId: params.connectionId,
    updatedAt: now,
  };

  if (!existing) {
    await db.insert(mirroredBoInventoryCounts).values({
      id: stableId("bo_cnt", params.tenantId, externalId),
      tenantId: params.tenantId,
      externalId,
      createdAt: now,
      ...values,
    });
    return {
      ok: true,
      message: "Recuento creado solo en Postgres (local).",
      externalId,
    };
  }

  // COMPLETED: only allow note updates (POS restriction).
  if ((existing.status ?? "").toUpperCase() === "COMPLETED") {
    await db
      .update(mirroredBoInventoryCounts)
      .set({
        note: values.note,
        raw: values.raw,
        updatedAt: now,
      })
      .where(eq(mirroredBoInventoryCounts.id, existing.id));
    return {
      ok: true,
      message: "Recuento COMPLETED: nota actualizada solo en Postgres (local).",
      externalId,
    };
  }

  await db
    .update(mirroredBoInventoryCounts)
    .set(values)
    .where(eq(mirroredBoInventoryCounts.id, existing.id));
  return {
    ok: true,
    message: "Recuento actualizado solo en Postgres (local).",
    externalId,
  };
}

export async function deleteLocalInventoryCount(params: {
  tenantId: string;
  externalId: string;
}): Promise<{ ok: boolean; message: string }> {
  const db = getDb();
  const existing = await db.query.mirroredBoInventoryCounts.findFirst({
    where: and(
      eq(mirroredBoInventoryCounts.tenantId, params.tenantId),
      eq(mirroredBoInventoryCounts.externalId, params.externalId),
    ),
  });
  if (!existing) return { ok: false, message: "Recuento no encontrado" };
  await db
    .delete(mirroredBoInventoryCounts)
    .where(eq(mirroredBoInventoryCounts.id, existing.id));
  return {
    ok: true,
    message: "Recuento eliminado solo en Postgres (local). Loyverse no cambia.",
  };
}

export async function writeLoyverseBackoffice(params: {
  tenantId: string;
  connectionId: string;
  kind: BoResourceKind;
  payload: Record<string, unknown>;
  /** Force local-only path (PO / ajustes / recuentos). */
  localOnly?: boolean;
}): Promise<{ ok: boolean; message: string; remote?: unknown }> {
  // PO, stock adjustments, inventory counts: never generic Loyverse write.
  if (LOCAL_BO_KINDS.has(params.kind) || params.localOnly) {
    if (params.kind === "purchase_orders") {
      const result = await upsertLocalPurchaseOrder({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        payload: params.payload,
      });
      return { ok: result.ok, message: result.message };
    }
    if (params.kind === "stock_adjustments") {
      const result = await upsertLocalStockAdjustment({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        payload: params.payload,
      });
      return { ok: result.ok, message: result.message };
    }
    if (params.kind === "inventory_counts") {
      const result = await upsertLocalInventoryCount({
        tenantId: params.tenantId,
        connectionId: params.connectionId,
        payload: params.payload,
      });
      return { ok: result.ok, message: result.message };
    }
    return {
      ok: false,
      message: "localOnly no aplica a este recurso Back Office.",
    };
  }

  const result = await writeBoResource(params.kind, params.payload);
  if (!result.ok) {
    return { ok: false, message: result.message, remote: result.json };
  }

  const resources =
    params.kind === "timeclock"
      ? (["timeclock"] as const)
      : (["timecards"] as const);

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
    await upsertLocalPurchaseOrder({
      tenantId: params.tenantId,
      connectionId:
        asString(params.patch.connectionId) ??
        (
          await db.query.mirroredBoPurchaseOrders.findFirst({
            where: and(
              eq(mirroredBoPurchaseOrders.tenantId, params.tenantId),
              eq(mirroredBoPurchaseOrders.externalId, params.externalId),
            ),
          })
        )?.connectionId ??
        "",
      payload: { ...params.patch, id: params.externalId },
    });
    return;
  }
  if (params.kind === "stock_adjustments") {
    const conn =
      asString(params.patch.connectionId) ??
      (
        await db.query.mirroredBoStockAdjustments.findFirst({
          where: and(
            eq(mirroredBoStockAdjustments.tenantId, params.tenantId),
            eq(mirroredBoStockAdjustments.externalId, params.externalId),
          ),
        })
      )?.connectionId ??
      "";
    await upsertLocalStockAdjustment({
      tenantId: params.tenantId,
      connectionId: conn,
      payload: { ...params.patch, id: params.externalId },
    });
    return;
  }
  if (params.kind === "inventory_counts") {
    const conn =
      asString(params.patch.connectionId) ??
      (
        await db.query.mirroredBoInventoryCounts.findFirst({
          where: and(
            eq(mirroredBoInventoryCounts.tenantId, params.tenantId),
            eq(mirroredBoInventoryCounts.externalId, params.externalId),
          ),
        })
      )?.connectionId ??
      "";
    await upsertLocalInventoryCount({
      tenantId: params.tenantId,
      connectionId: conn,
      payload: { ...params.patch, id: params.externalId },
    });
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
