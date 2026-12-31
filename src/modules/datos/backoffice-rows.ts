import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  mirroredBoInventoryCounts,
  mirroredBoPurchaseOrders,
  mirroredBoStockAdjustments,
  mirroredBoTimecards,
} from "@/lib/db/schema";
import {
  countDescuadreLines,
  normalizeAdjLine,
  normalizeCountLine,
  sumNormalizedLineAmounts,
} from "@/modules/integrations/loyverse/backoffice";

function looksLikeMilliQty(v: unknown): boolean {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && Number.isInteger(n) && Math.abs(n) >= 100;
}

function ensureAdjLines(
  lines: unknown,
): Record<string, unknown>[] {
  if (!Array.isArray(lines)) return [];
  return lines.map((ln) => {
    if (!ln || typeof ln !== "object") return {};
    const row = ln as Record<string, unknown>;
    if (row.costRaw != null || row.quantityRaw != null) return row;
    if (looksLikeMilliQty(row.quantity) || looksLikeMilliQty(row.cost)) {
      return normalizeAdjLine(row);
    }
    return row;
  });
}

function ensureCountLines(
  lines: unknown,
): Record<string, unknown>[] {
  if (!Array.isArray(lines)) return [];
  return lines.map((ln) => {
    if (!ln || typeof ln !== "object") return {};
    const row = ln as Record<string, unknown>;
    if (row.expectedRaw != null || row.countRaw != null) return row;
    if (
      looksLikeMilliQty(row.expected) ||
      looksLikeMilliQty(row.count) ||
      looksLikeMilliQty(row.difference)
    ) {
      return normalizeCountLine(row);
    }
    return row;
  });
}

export const BO_DATOS_RESOURCES = [
  "ordenes_compra",
  "ajustes_stock",
  "recuentos",
  "ponche_horas",
] as const;

export type BoDatosResource = (typeof BO_DATOS_RESOURCES)[number];

export function isBoDatosResource(v: string): v is BoDatosResource {
  return (BO_DATOS_RESOURCES as readonly string[]).includes(v);
}

export async function loadBoDatosRows(params: {
  tenantId: string;
  resource: BoDatosResource;
  limit: number;
  dateFromAt: Date | null;
  dateToAt: Date | null;
}): Promise<{
  rows: Record<string, unknown>[];
  editable: boolean;
  writableResource: string | null;
  viewOnly: boolean;
}> {
  const db = getDb();
  const { tenantId, resource, limit, dateFromAt, dateToAt } = params;

  if (resource === "ordenes_compra") {
    const rows = await db
      .select()
      .from(mirroredBoPurchaseOrders)
      .where(
        and(
          eq(mirroredBoPurchaseOrders.tenantId, tenantId),
          dateFromAt
            ? gte(mirroredBoPurchaseOrders.documentDate, dateFromAt)
            : undefined,
          dateToAt
            ? lte(mirroredBoPurchaseOrders.documentDate, dateToAt)
            : undefined,
        ),
      )
      .orderBy(desc(mirroredBoPurchaseOrders.documentDate))
      .limit(limit);
    return {
      rows: rows.map((r) => ({
        id: r.id,
        externalId: r.externalId,
        numero: r.documentNumber ?? "—",
        estado: r.status ?? "—",
        tienda: r.storeName ?? r.storeExternalId ?? "—",
        proveedor: r.supplierName ?? r.supplierExternalId ?? "—",
        fecha: r.documentDate,
        esperado: r.expectedAt,
        completado: r.completedAt,
        total: r.totalAmount,
        recibido: r.receivedCurrent,
        recibidoTotal: r.receivedTotal,
        costoAterrizaje: r.amountLandedCost,
        vencida: r.expired == null ? "—" : r.expired ? "Sí" : "No",
        merchant: r.merchantName ?? "—",
        nota: r.note ?? "—",
        lineCount: Array.isArray(r.lines) ? r.lines.length : 0,
        landedCostCount: Array.isArray(r.landedCosts) ? r.landedCosts.length : 0,
        lines: r.lines ?? [],
        landedCosts: r.landedCosts ?? [],
        updatedAt: r.updatedAt,
        raw: r.raw,
      })),
      editable: false,
      writableResource: "purchase_orders",
      viewOnly: false,
    };
  }

  if (resource === "ajustes_stock") {
    const rows = await db
      .select()
      .from(mirroredBoStockAdjustments)
      .where(
        and(
          eq(mirroredBoStockAdjustments.tenantId, tenantId),
          dateFromAt
            ? gte(mirroredBoStockAdjustments.documentDate, dateFromAt)
            : undefined,
          dateToAt
            ? lte(mirroredBoStockAdjustments.documentDate, dateToAt)
            : undefined,
        ),
      )
      .orderBy(desc(mirroredBoStockAdjustments.documentDate))
      .limit(limit);
    return {
      rows: rows.map((r) => ({
        id: r.id,
        externalId: r.externalId,
        numero: r.documentNumber ?? "—",
        // Stock adjustments have no status in Loyverse BO — omit estado.
        tienda: r.storeName ?? r.storeExternalId ?? "—",
        motivo: r.reason ?? "—",
        cantidad: r.quantityAdjusted,
        total: r.totalAmount,
        empleado: r.employeeName ?? r.employeeExternalId ?? "—",
        fecha: r.documentDate,
        nota: r.note ?? "—",
        lineCount: Array.isArray(r.lines) ? r.lines.length : 0,
        lines: ensureAdjLines(r.lines),
        updatedAt: r.updatedAt,
        raw: r.raw,
      })),
      editable: false,
      writableResource: "stock_adjustments",
      viewOnly: false,
    };
  }

  if (resource === "recuentos") {
    const rows = await db
      .select()
      .from(mirroredBoInventoryCounts)
      .where(
        and(
          eq(mirroredBoInventoryCounts.tenantId, tenantId),
          dateFromAt
            ? gte(mirroredBoInventoryCounts.documentDate, dateFromAt)
            : undefined,
          dateToAt
            ? lte(mirroredBoInventoryCounts.documentDate, dateToAt)
            : undefined,
        ),
      )
      .orderBy(desc(mirroredBoInventoryCounts.documentDate))
      .limit(limit);
    return {
      rows: rows.map((r) => {
        const lines = ensureCountLines(r.lines);
        const descuadre = countDescuadreLines(lines);
        return {
          id: r.id,
          externalId: r.externalId,
          numero: r.documentNumber ?? "—",
          estado: r.status ?? "—",
          tienda: r.storeName ?? r.storeExternalId ?? "—",
          empleado: r.employeeName ?? r.employeeExternalId ?? "—",
          fecha: r.documentDate,
          reconciliado: r.reconciledAt,
          total: (() => {
            if (r.totalAmount != null) return r.totalAmount;
            const sum = sumNormalizedLineAmounts(lines);
            return sum == null ? null : String(sum);
          })(),
          descuadre,
          nota: r.note ?? "—",
          lineCount: lines.length,
          lines,
          updatedAt: r.updatedAt,
          raw: r.raw,
        };
      }),
      editable: false,
      writableResource: "inventory_counts",
      viewOnly: false,
    };
  }

  // ponche_horas. Some timecards only have a clock-out.
  const punchAt = sql`coalesce(${mirroredBoTimecards.clockInAt}, ${mirroredBoTimecards.clockOutAt})`;
  const rows = await db
    .select()
    .from(mirroredBoTimecards)
    .where(
      and(
        eq(mirroredBoTimecards.tenantId, tenantId),
        dateFromAt ? sql`${punchAt} >= ${dateFromAt.toISOString()}::timestamptz` : undefined,
        dateToAt ? sql`${punchAt} <= ${dateToAt.toISOString()}::timestamptz` : undefined,
      ),
    )
    .orderBy(desc(punchAt))
    .limit(limit);
  return {
    rows: rows.map((r) => ({
      id: r.id,
      externalId: r.externalId,
      tipo: r.kind === "timeclock_row" ? "Horas" : "Ponche",
      evento: r.eventType ?? "—",
      empleado: r.employeeName ?? r.employeeExternalId ?? "—",
      tienda: r.storeName ?? r.storeExternalId ?? "—",
      entrada: r.clockInAt,
      salida: r.clockOutAt,
      horas: r.durationHours,
      abierto:
        r.isOpened == null ? "—" : r.isOpened ? "Abierto" : "Cerrado",
      fueraRango:
        r.isOutsideOfRange == null
          ? "—"
          : r.isOutsideOfRange
            ? "Sí"
            : "No",
      editado: r.editedAt,
      nota: r.note ?? "—",
      updatedAt: r.updatedAt,
      raw: r.raw,
      kind: r.kind,
    })),
    editable: false,
    writableResource: "timecards",
    viewOnly: false,
  };
}

export async function countBoDatos(tenantId: string) {
  const db = getDb();
  const [po, adj, cnt, tc] = await Promise.all([
    db.execute(
      sql`select count(*)::int as n from mirrored_bo_purchase_orders where tenant_id = ${tenantId}`,
    ),
    db.execute(
      sql`select count(*)::int as n from mirrored_bo_stock_adjustments where tenant_id = ${tenantId}`,
    ),
    db.execute(
      sql`select count(*)::int as n from mirrored_bo_inventory_counts where tenant_id = ${tenantId}`,
    ),
    db.execute(
      sql`select count(*)::int as n from mirrored_bo_timecards where tenant_id = ${tenantId}`,
    ),
  ]);
  const n = (r: unknown) =>
    Number(
      (r as { rows?: Array<{ n: number }> }).rows?.[0]?.n ??
        (Array.isArray(r) ? (r as Array<{ n: number }>)[0]?.n : 0) ??
        0,
    );
  return {
    ordenes_compra: n(po),
    ajustes_stock: n(adj),
    recuentos: n(cnt),
    ponche_horas: n(tc),
  };
}
