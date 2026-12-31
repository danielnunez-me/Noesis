/** Shared, client-safe description of the Loyverse sync blocks and results. */

export type SyncBlockId = "official" | "history" | "backoffice";
export type SyncMode = "incremental" | "full";

export type SyncCounts = { created: number; updated: number; skipped: number };
export type SyncSummary = Record<string, SyncCounts>;

export type SyncProgress = {
  message: string;
  /** 0-based index of the step in progress. */
  step: number;
  steps: number;
  /** Fraction 0..1 inside the current step, when known. */
  fraction?: number | null;
};

export type SyncTable = { key: string; label: string; table: string };

export type SyncBlock = {
  id: SyncBlockId;
  title: string;
  source: string;
  description: string;
  incrementalLabel: string;
  incrementalHint: string;
  fullHint: string;
  fullWarning: string[];
  tables: SyncTable[];
};

export type SyncRunView = {
  id: string;
  block: SyncBlockId;
  mode: SyncMode;
  status: "running" | "ok" | "error";
  startedAt: string | null;
  finishedAt: string | null;
  error: string | null;
  progress: SyncProgress | null;
  summary: SyncSummary | null;
  notes: string[];
};

export type SyncBlockState = {
  available: boolean;
  unavailableReason: string | null;
  lastSuccessAt: string | null;
  lastRun: SyncRunView | null;
  /** Extra context, e.g. stored history range. */
  info: string | null;
  warning: string | null;
};

export type SyncOverview = {
  canSync: boolean;
  timeZone: string;
  activeRun: SyncRunView | null;
  blocks: Record<SyncBlockId, SyncBlockState>;
};

export const SYNC_HISTORY_START = "2026-01-01T00:00:00.000Z";

export const SYNC_BLOCKS: SyncBlock[] = [
  {
    id: "official",
    title: "API Oficial",
    source: "api.loyverse.com",
    description: "Catálogo, inventario, clientes y configuración de la tienda.",
    incrementalLabel: "Actualizar catálogo e inventario",
    incrementalHint: "Trae solo lo nuevo o modificado desde la última vez.",
    fullHint: "Vuelve a descargar todo el catálogo y el inventario.",
    fullWarning: [
      "Se descargará de nuevo todo el catálogo, el inventario y los clientes.",
      "Los cambios hechos solo en Noesis sobre registros que también existen en Loyverse se reemplazarán con los datos de Loyverse.",
    ],
    tables: [
      { key: "stores", label: "Tiendas", table: "stores" },
      { key: "categories", label: "Categorías", table: "mirrored_categories" },
      { key: "items", label: "Productos", table: "mirrored_items" },
      { key: "variants", label: "Variantes", table: "mirrored_variants" },
      { key: "inventory", label: "Inventario", table: "mirrored_inventory_levels" },
      { key: "employees", label: "Empleados", table: "mirrored_employees" },
      { key: "customers", label: "Clientes", table: "mirrored_customers" },
      { key: "suppliers", label: "Proveedores", table: "mirrored_suppliers" },
      { key: "paymentTypes", label: "Tipos de pago", table: "mirrored_payment_types" },
      { key: "taxes", label: "Impuestos", table: "mirrored_taxes" },
      { key: "discounts", label: "Descuentos", table: "mirrored_discounts" },
      { key: "modifiers", label: "Modificadores", table: "mirrored_modifiers" },
      { key: "posDevices", label: "Dispositivos POS", table: "mirrored_pos_devices" },
    ],
  },
  {
    id: "history",
    title: "Turnos y recibos",
    source: "api.loyverse.com",
    description: "Historial de ventas y turnos de caja. Nunca se borra ni se oculta.",
    incrementalLabel: "Actualizar turnos y recibos",
    incrementalHint:
      "Trae lo nuevo y los cambios. Si falta historial desde el 01/01/2026, lo completa.",
    fullHint: "Revisa todo el historial desde el 01/01/2026.",
    fullWarning: [
      "Se revisará todo el historial de turnos y recibos desde el 01/01/2026.",
      "Puede tardar varios minutos. Los registros guardados se conservan: solo se agregan los que faltan y se actualizan los que cambiaron en Loyverse.",
    ],
    tables: [
      { key: "shifts", label: "Turnos", table: "mirrored_shifts" },
      { key: "receipts", label: "Recibos", table: "mirrored_receipts" },
      { key: "receiptLines", label: "Líneas de recibos", table: "mirrored_receipt_lines" },
    ],
  },
  {
    id: "backoffice",
    title: "Back Office",
    source: "r.loyverse.com (inicio de sesión)",
    description: "Compras, movimientos de inventario y asistencia del personal.",
    incrementalLabel: "Actualizar Back Office",
    incrementalHint:
      "Trae documentos nuevos o modificados y revisa los abiertos y las compras recientes.",
    fullHint: "Vuelve a descargar el detalle de cada documento.",
    fullWarning: [
      "Se descargará de nuevo el detalle de cada orden de compra, ajuste, recuento y ponche. Puede tardar varios minutos.",
      "Las ediciones hechas solo en Noesis sobre documentos que vienen de Loyverse se reemplazarán con los datos de Loyverse.",
    ],
    tables: [
      { key: "purchase_orders", label: "Órdenes de compra", table: "mirrored_bo_purchase_orders" },
      { key: "stock_adjustments", label: "Ajustes de stock", table: "mirrored_bo_stock_adjustments" },
      { key: "inventory_counts", label: "Recuentos de inventario", table: "mirrored_bo_inventory_counts" },
      { key: "timecards", label: "Ponches", table: "mirrored_bo_timecards" },
      { key: "timeclock", label: "Horas por empleado", table: "mirrored_bo_timecards" },
    ],
  },
];

export function getSyncBlock(id: unknown): SyncBlock | undefined {
  return SYNC_BLOCKS.find((b) => b.id === id);
}

export function emptyCounts(): SyncCounts {
  return { created: 0, updated: 0, skipped: 0 };
}

export function totalCounts(summary: SyncSummary | null | undefined): SyncCounts {
  const total = emptyCounts();
  for (const c of Object.values(summary ?? {})) {
    total.created += c.created;
    total.updated += c.updated;
    total.skipped += c.skipped;
  }
  return total;
}

export function describeCounts(c: SyncCounts): string {
  return `${c.created} creados · ${c.updated} actualizados · ${c.skipped} omitidos`;
}

/** Map stored sync_runs.kind (including legacy kinds) to a block. */
export function classifyRun(
  kind: string,
  stats: Record<string, unknown> | null | undefined,
): { block: SyncBlockId; mode: SyncMode } | null {
  switch (kind) {
    case "history_incremental":
      return { block: "history", mode: "incremental" };
    case "history_full":
    case "historical":
      return { block: "history", mode: "full" };
    case "backoffice":
      return { block: "backoffice", mode: "incremental" };
    case "backoffice_full":
      return { block: "backoffice", mode: "full" };
    case "backfill":
      return { block: "official", mode: "full" };
    case "incremental":
      // Legacy history runs shared this kind with the catalog pull.
      return stats && "shiftPages" in stats
        ? { block: "history", mode: "incremental" }
        : { block: "official", mode: "incremental" };
    default:
      return null;
  }
}

export function runKind(block: SyncBlockId, mode: SyncMode): string {
  if (block === "official") return mode === "full" ? "backfill" : "incremental";
  if (block === "history") return mode === "full" ? "history_full" : "history_incremental";
  return mode === "full" ? "backoffice_full" : "backoffice";
}
