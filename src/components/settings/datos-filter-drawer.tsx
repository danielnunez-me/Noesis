"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  FIXED_PAYROLL_FREQUENCIES,
  frequencyOptions,
  PAYROLL_PAYMENT_METHODS,
  RECURRING_STATUSES,
  STAFF_EXPENSE_CATEGORIES,
  STAFF_EXPENSE_FREQUENCIES,
  STAFF_EXPENSE_STATUSES,
  staffExpenseInRange,
  statusOptions,
} from "@/modules/datos/payroll-plan";

export type TriState = "any" | "yes" | "no";

export type DatosFilters = {
  hasName: TriState;
  hasDescription: TriState;
  hasColor: TriState;
  trackStock: TriState;
  hasCategory: TriState;
  hasVariants: TriState;
  hasSku: TriState;
  hasBarcode: TriState;
  hasTaxes: TriState;
  hasModifiers: TriState;
  stockLevel: "any" | "with_stock" | "sin_stock" | "bajo";
  minPrice: string;
  maxPrice: string;
  minCost: string;
  maxCost: string;
  categoryName: string;
  storeName: string;
  hasEmail: TriState;
  hasPhone: TriState;
  isOwner: TriState;
  minVisits: string;
  minSpent: string;
  maxSpent: string;
  minPoints: string;
  maxPoints: string;
  hasCustomerCode: TriState;
  hasContact: TriState;
  hasWebsite: TriState;
  hasCity: TriState;
  discountType: string;
  minDiscountPct: string;
  maxDiscountPct: string;
  restrictedAccess: TriState;
  discountStoreName: string;
  minTotal: string;
  maxTotal: string;
  manualCategory: string;
  /** Turnos: closed vs open (official closed_at). */
  shiftClosed: TriState;
  /** Turnos: store display name. */
  shiftStoreName: string;
  minNetSales: string;
  maxNetSales: string;
  minActualCash: string;
  maxActualCash: string;
  /** Turnos: actual cash ≠ expected cash. */
  hasDescuadre: TriState;
  /** Turnos / Recibos: inclusive date range (YYYY-MM-DD). */
  dateFrom: string;
  dateTo: string;
  /** Recibos: SALE / REFUND. */
  receiptType: string;
  /** Recibos: has associated customer. */
  hasReceiptCustomer: TriState;
  /** Recibos: total_discount > 0. */
  hasReceiptDiscount: TriState;
  /** Recibos: resolved store name. */
  receiptStoreName: string;
  /** Back Office: status / estado (CLOSED, IN_PROGRESS, LOSS, …). */
  boStatus: string;
  /** Back Office: employee / merchant display name. */
  boEmployeeName: string;
  /** Back Office ajustes: reason (LOSS, DAMAGED, …). */
  boReason: string;
  /** Back Office ponche: open clock (isOpened). */
  boOpened: TriState;
  /** Back Office órdenes: supplier display name. */
  boSupplier: string;
  /** Gastos: categoría. */
  expenseCategory: string;
  /** Gastos: método de pago. */
  expensePaymentMethod: string;
  /** Gastos: estado. */
  expenseStatus: string;
  /** Socios: activo / inactivo. */
  partnerStatus: string;
  /** Nómina: empleado display name. */
  payrollEmployeeName: string;
  /** Nómina: pendiente / pagado. */
  payrollStatus: string;
  /** Nómina Fija / Gastos de Personal: frecuencia. */
  payrollFrequency: string;
  /** When true, Datos API includes soft-deleted rows (visual cue in table). */
  showDeleted: boolean;
};

export const EMPTY_DATOS_FILTERS: DatosFilters = {
  hasName: "any",
  hasDescription: "any",
  hasColor: "any",
  trackStock: "any",
  hasCategory: "any",
  hasVariants: "any",
  hasSku: "any",
  hasBarcode: "any",
  hasTaxes: "any",
  hasModifiers: "any",
  stockLevel: "any",
  minPrice: "",
  maxPrice: "",
  minCost: "",
  maxCost: "",
  categoryName: "",
  storeName: "",
  hasEmail: "any",
  hasPhone: "any",
  isOwner: "any",
  minVisits: "",
  minSpent: "",
  maxSpent: "",
  minPoints: "",
  maxPoints: "",
  hasCustomerCode: "any",
  hasContact: "any",
  hasWebsite: "any",
  hasCity: "any",
  discountType: "",
  minDiscountPct: "",
  maxDiscountPct: "",
  restrictedAccess: "any",
  discountStoreName: "",
  minTotal: "",
  maxTotal: "",
  manualCategory: "",
  shiftClosed: "any",
  shiftStoreName: "",
  minNetSales: "",
  maxNetSales: "",
  minActualCash: "",
  maxActualCash: "",
  hasDescuadre: "any",
  dateFrom: "",
  dateTo: "",
  receiptType: "",
  hasReceiptCustomer: "any",
  hasReceiptDiscount: "any",
  receiptStoreName: "",
  boStatus: "",
  boEmployeeName: "",
  boReason: "",
  boOpened: "any",
  boSupplier: "",
  expenseCategory: "",
  expensePaymentMethod: "",
  expenseStatus: "",
  partnerStatus: "",
  payrollEmployeeName: "",
  payrollStatus: "",
  payrollFrequency: "",
  showDeleted: false,
};

/** YYYY-MM-DD in America/Caracas (business timezone). */
export function ymdCaracas(d: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(d);
}

/** Rolling last ~30 days ending today (Caracas). */
export function lastMonthDateRange(now: Date = new Date()): {
  dateFrom: string;
  dateTo: string;
} {
  const dateTo = ymdCaracas(now);
  const from = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
  return { dateFrom: ymdCaracas(from), dateTo };
}

/** Calendar current month in America/Caracas (1st → today). */
export function currentMonthDateRange(now: Date = new Date()): {
  dateFrom: string;
  dateTo: string;
} {
  const dateTo = ymdCaracas(now);
  const parts = dateTo.split("-");
  const dateFrom = `${parts[0]}-${parts[1]}-01`;
  return { dateFrom, dateTo };
}

/** Full current month in America/Caracas (1st → last calendar day). */
export function currentMonthFullDateRange(now: Date = new Date()): {
  dateFrom: string;
  dateTo: string;
} {
  const today = ymdCaracas(now);
  const [year, month] = today.split("-").map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, "0");
  return {
    dateFrom: `${year}-${mm}-01`,
    dateTo: `${year}-${mm}-${String(lastDay).padStart(2, "0")}`,
  };
}

/**
 * Defaults for first view / Limpiar.
 * Turnos + Recibos: rolling ~30 days.
 * Back Office tabs: fixed current calendar month (same first-load pattern).
 */
export function defaultDatosFiltersForResource(
  resource: ResourceId,
): DatosFilters {
  if (resource === "turnos" || resource === "recibos") {
    const { dateFrom, dateTo } = lastMonthDateRange();
    return { ...EMPTY_DATOS_FILTERS, dateFrom, dateTo };
  }
  if (resource === "gastos") {
    const { dateFrom, dateTo } = currentMonthFullDateRange();
    return { ...EMPTY_DATOS_FILTERS, dateFrom, dateTo };
  }
  if (
    resource === "ordenes_compra" ||
    resource === "ajustes_stock" ||
    resource === "recuentos" ||
    resource === "ponche_horas" ||
    resource === "nomina"
  ) {
    const { dateFrom, dateTo } = currentMonthDateRange();
    return { ...EMPTY_DATOS_FILTERS, dateFrom, dateTo };
  }
  return { ...EMPTY_DATOS_FILTERS };
}

/** Resources whose mirrors have deleted_at (toggle is meaningful). */
export function resourceSupportsSoftDelete(resource: ResourceId): boolean {
  return (
    resource === "productos" ||
    resource === "categorias" ||
    resource === "clientes" ||
    resource === "empleados" ||
    resource === "proveedores" ||
    resource === "descuentos" ||
    resource === "modificadores" ||
    resource === "tipos_pago" ||
    resource === "impuestos" ||
    resource === "dispositivos_pos" ||
    resource === "gastos" ||
    resource === "socios" ||
    resource === "nomina" ||
    resource === "nomina_fija" ||
    resource === "gastos_personal"
  );
}

export type DatosFilterOptions = {
  categories: string[];
  stores: string[];
  /** Back Office status / estado values. */
  statuses?: string[];
  /** Back Office employee / merchant names. */
  employees?: string[];
  /** Back Office adjustment reasons. */
  reasons?: string[];
  /** Back Office purchase-order suppliers. */
  suppliers?: string[];
};

type ResourceId =
  | "productos"
  | "categorias"
  | "clientes"
  | "empleados"
  | "proveedores"
  | "descuentos"
  | "modificadores"
  | "tipos_pago"
  | "impuestos"
  | "dispositivos_pos"
  | "tiendas"
  | "turnos"
  | "recibos"
  | "ordenes_compra"
  | "ajustes_stock"
  | "recuentos"
  | "ponche_horas"
  | "gastos"
  | "socios"
  | "nomina"
  | "nomina_fija"
  | "gastos_personal";

function stripHtml(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim();
}

function textOf(row: Record<string, unknown>, keys: string[]): string {
  for (const k of keys) {
    const v = row[k];
    if (v != null && String(v).trim()) return String(v);
  }
  return "";
}

/** Calendar day YYYY-MM-DD from ISO / Date (UTC date portion of Loyverse timestamps). */
function rowDateKey(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "string") {
    const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function matchesDateRange(
  value: unknown,
  from: string,
  to: string,
): boolean {
  if (!from && !to) return true;
  const key = rowDateKey(value);
  if (!key) return false;
  if (from && key < from) return false;
  if (to && key > to) return false;
  return true;
}

function numOf(v: unknown): number | null {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function matchesTri(value: boolean, state: TriState): boolean {
  if (state === "any") return true;
  return state === "yes" ? value : !value;
}

function isPresentLabel(v: unknown): boolean {
  if (v == null) return false;
  const s = String(v).trim();
  return Boolean(s) && s !== "—";
}

function productPriceRange(row: Record<string, unknown>): {
  min: number | null;
  max: number | null;
} {
  const prices: number[] = [];
  const itemPrice = numOf(row.price);
  if (itemPrice != null) prices.push(itemPrice);
  const variants = Array.isArray(row.variants) ? row.variants : [];
  for (const v of variants) {
    if (!v || typeof v !== "object") continue;
    const p = numOf((v as Record<string, unknown>).price);
    if (p != null) prices.push(p);
  }
  if (!prices.length) return { min: null, max: null };
  return { min: Math.min(...prices), max: Math.max(...prices) };
}

function productCostRange(row: Record<string, unknown>): {
  min: number | null;
  max: number | null;
} {
  const costs: number[] = [];
  const itemCost = numOf(row.cost);
  if (itemCost != null) costs.push(itemCost);
  const variants = Array.isArray(row.variants) ? row.variants : [];
  for (const v of variants) {
    if (!v || typeof v !== "object") continue;
    const c = numOf((v as Record<string, unknown>).cost);
    if (c != null) costs.push(c);
  }
  if (!costs.length) return { min: null, max: null };
  return { min: Math.min(...costs), max: Math.max(...costs) };
}

function inventoryLevels(
  row: Record<string, unknown>,
): { storeName: string; inStock: number | null }[] {
  const byStore = Array.isArray(row.inventoryByStore)
    ? row.inventoryByStore
    : [];
  if (byStore.length) {
    return byStore
      .filter((level): level is Record<string, unknown> =>
        Boolean(level && typeof level === "object"),
      )
      .map((level) => ({
        storeName: String(level.storeName ?? level.storeExternalId ?? ""),
        inStock: numOf(level.inStock),
      }));
  }
  const variants = Array.isArray(row.variants) ? row.variants : [];
  const levels: { storeName: string; inStock: number | null }[] = [];
  for (const v of variants) {
    if (!v || typeof v !== "object") continue;
    const inv = (v as Record<string, unknown>).inventory;
    if (!Array.isArray(inv)) continue;
    for (const level of inv) {
      if (!level || typeof level !== "object") continue;
      const rec = level as Record<string, unknown>;
      levels.push({
        storeName: String(rec.storeName ?? rec.storeExternalId ?? ""),
        inStock: numOf(rec.inStock),
      });
    }
  }
  return levels;
}

function productStockTotal(row: Record<string, unknown>): number | null {
  const levels = inventoryLevels(row);
  if (!levels.length) return null;
  let total = 0;
  let found = false;
  for (const level of levels) {
    if (level.inStock != null) {
      total += level.inStock;
      found = true;
    }
  }
  return found ? total : null;
}

function productHasRealVariants(row: Record<string, unknown>): boolean {
  if (typeof row.hasRealVariants === "boolean") return row.hasRealVariants;
  const variantCount =
    typeof row.variantCount === "number"
      ? row.variantCount
      : Array.isArray(row.variants)
        ? row.variants.length
        : 0;
  return variantCount > 0;
}

export function collectProductosFilterOptions(
  rows: Record<string, unknown>[],
): DatosFilterOptions {
  const categories = new Set<string>();
  const stores = new Set<string>();
  for (const row of rows) {
    const cat = textOf(row, ["category"]).trim();
    if (cat && cat !== "—") categories.add(cat);
    for (const level of inventoryLevels(row)) {
      if (level.storeName.trim()) stores.add(level.storeName.trim());
    }
  }
  return {
    categories: Array.from(categories).sort((a, b) =>
      a.localeCompare(b, "es", { sensitivity: "base" }),
    ),
    stores: Array.from(stores).sort((a, b) =>
      a.localeCompare(b, "es", { sensitivity: "base" }),
    ),
  };
}

/** Store names from discount `stores` label (comma-joined). */
export function collectDescuentosFilterOptions(
  rows: Record<string, unknown>[],
): DatosFilterOptions {
  const stores = new Set<string>();
  for (const row of rows) {
    const label = textOf(row, ["stores"]).trim();
    if (!label || label === "Todas" || label === "—") continue;
    for (const part of label.split(",")) {
      const name = part.trim();
      if (name) stores.add(name);
    }
  }
  return {
    categories: [],
    stores: Array.from(stores).sort((a, b) =>
      a.localeCompare(b, "es", { sensitivity: "base" }),
    ),
  };
}

/** Store names from turnos enriched `store` label. */
export function collectTurnosFilterOptions(
  rows: Record<string, unknown>[],
): DatosFilterOptions {
  const stores = new Set<string>();
  for (const row of rows) {
    const name = textOf(row, ["store"]).trim();
    if (name && name !== "—") stores.add(name);
  }
  return {
    categories: [],
    stores: Array.from(stores).sort((a, b) =>
      a.localeCompare(b, "es", { sensitivity: "base" }),
    ),
  };
}

/** Store names from recibos enriched `store` label. */
export function collectRecibosFilterOptions(
  rows: Record<string, unknown>[],
): DatosFilterOptions {
  return collectTurnosFilterOptions(rows);
}

/** Stores / status / employee / reason from Back Office Datos rows. */
export function collectBoFilterOptions(
  rows: Record<string, unknown>[],
): DatosFilterOptions {
  const stores = new Set<string>();
  const statuses = new Set<string>();
  const employees = new Set<string>();
  const reasons = new Set<string>();
  const suppliers = new Set<string>();
  for (const row of rows) {
    const store = textOf(row, ["tienda", "store"]).trim();
    if (store && store !== "—") stores.add(store);
    const status = textOf(row, ["estado", "status"]).trim();
    if (status && status !== "—") statuses.add(status);
    const emp = textOf(row, ["empleado", "merchant"]).trim();
    if (emp && emp !== "—") employees.add(emp);
    const reason = textOf(row, ["motivo", "reason"]).trim();
    if (reason && reason !== "—") reasons.add(reason);
    const supplier = textOf(row, ["proveedor", "supplier", "supplierName"]).trim();
    if (supplier && supplier !== "—") suppliers.add(supplier);
  }
  const sortEs = (a: string, b: string) =>
    a.localeCompare(b, "es", { sensitivity: "base" });
  return {
    categories: [],
    stores: Array.from(stores).sort(sortEs),
    statuses: Array.from(statuses).sort(sortEs),
    employees: Array.from(employees).sort(sortEs),
    reasons: Array.from(reasons).sort(sortEs),
    suppliers: Array.from(suppliers).sort(sortEs),
  };
}

export function countActiveDatosFilters(
  filters: DatosFilters,
  resource: ResourceId,
  opts?: { gastosView?: "movimientos" | "recurrentes" },
): number {
  let n = 0;
  const relevant = relevantKeys(resource).filter((key) => {
    if (
      resource === "gastos" &&
      opts?.gastosView === "recurrentes" &&
      (key === "dateFrom" || key === "dateTo")
    ) {
      return false;
    }
    return true;
  });
  for (const key of relevant) {
    const empty = EMPTY_DATOS_FILTERS[key];
    if (filters[key] !== empty) n += 1;
  }
  return n;
}

function relevantKeys(resource: ResourceId): (keyof DatosFilters)[] {
  const softDelete: (keyof DatosFilters)[] = resourceSupportsSoftDelete(
    resource,
  )
    ? ["showDeleted"]
    : [];
  switch (resource) {
    case "productos":
      return [
        ...softDelete,
        "hasName",
        "hasDescription",
        "hasSku",
        "hasBarcode",
        "trackStock",
        "hasCategory",
        "categoryName",
        "hasVariants",
        "hasTaxes",
        "hasModifiers",
        "stockLevel",
        "storeName",
        "minPrice",
        "maxPrice",
        "minCost",
        "maxCost",
      ];
    case "categorias":
      return [...softDelete, "hasName", "hasColor"];
    case "clientes":
      return [
        ...softDelete,
        "hasName",
        "hasEmail",
        "hasPhone",
        "hasCustomerCode",
        "minVisits",
        "minSpent",
        "maxSpent",
        "minPoints",
        "maxPoints",
      ];
    case "empleados":
      return [...softDelete, "hasName", "hasEmail", "isOwner"];
    case "proveedores":
      return [
        ...softDelete,
        "hasName",
        "hasEmail",
        "hasPhone",
        "hasContact",
        "hasWebsite",
        "hasCity",
      ];
    case "descuentos":
      return [
        ...softDelete,
        "hasName",
        "discountType",
        "minDiscountPct",
        "maxDiscountPct",
        "restrictedAccess",
        "discountStoreName",
      ];
    case "recibos":
      return [
        "dateFrom",
        "dateTo",
        "receiptType",
        "receiptStoreName",
        "hasReceiptCustomer",
        "hasReceiptDiscount",
        "minTotal",
        "maxTotal",
      ];
    case "ordenes_compra":
      return [
        "dateFrom",
        "dateTo",
        "shiftStoreName",
        "boStatus",
        "boEmployeeName",
        "boSupplier",
        "minTotal",
        "maxTotal",
      ];
    case "ajustes_stock":
      return [
        "dateFrom",
        "dateTo",
        "shiftStoreName",
        "boReason",
        "minTotal",
        "maxTotal",
      ];
    case "recuentos":
      return [
        "dateFrom",
        "dateTo",
        "shiftStoreName",
        "boStatus",
        "boEmployeeName",
        "minTotal",
        "maxTotal",
      ];
    case "ponche_horas":
      return [
        "dateFrom",
        "dateTo",
        "shiftStoreName",
        "boEmployeeName",
        "boOpened",
      ];
    case "gastos":
      return [
        ...softDelete,
        "dateFrom",
        "dateTo",
        "expenseCategory",
        "expensePaymentMethod",
        "expenseStatus",
        "minTotal",
        "maxTotal",
      ];
    case "socios":
      return [...softDelete, "partnerStatus", "hasEmail", "hasPhone"];
    case "nomina":
      return [
        ...softDelete,
        "dateFrom",
        "dateTo",
        "payrollEmployeeName",
        "payrollStatus",
      ];
    case "nomina_fija":
      return [
        ...softDelete,
        "payrollEmployeeName",
        "payrollFrequency",
        "expensePaymentMethod",
        "payrollStatus",
        "minTotal",
        "maxTotal",
      ];
    case "gastos_personal":
      return [
        ...softDelete,
        "dateFrom",
        "dateTo",
        "payrollEmployeeName",
        "expenseCategory",
        "payrollFrequency",
        "expensePaymentMethod",
        "payrollStatus",
        "minTotal",
        "maxTotal",
      ];
    case "modificadores":
    case "tipos_pago":
    case "impuestos":
    case "dispositivos_pos":
      return [...softDelete, "hasName"];
    case "tiendas":
      return ["hasName"];
    case "turnos":
      return [
        "dateFrom",
        "dateTo",
        "shiftClosed",
        "shiftStoreName",
        "minNetSales",
        "maxNetSales",
        "minActualCash",
        "maxActualCash",
        "hasDescuadre",
      ];
    default:
      return ["hasName"];
  }
}

export function applyDatosFilters(
  rows: Record<string, unknown>[],
  filters: DatosFilters,
  resource: ResourceId,
): Record<string, unknown>[] {
  return rows.filter((row) => {
    if (
      !matchesTri(
        Boolean(textOf(row, ["name", "Nombre", "title"]).trim()),
        filters.hasName,
      )
    ) {
      return false;
    }

    if (
      !matchesTri(
        stripHtml(textOf(row, ["description", "Descripcion", "body"])).length >
          0,
        filters.hasDescription,
      )
    ) {
      return false;
    }

    if (
      !matchesTri(
        Boolean(textOf(row, ["color", "Color"]).trim()),
        filters.hasColor,
      )
    ) {
      return false;
    }

    if (!matchesTri(Boolean(row.trackStock), filters.trackStock)) return false;

    if (
      !matchesTri(isPresentLabel(textOf(row, ["category"])), filters.hasCategory)
    ) {
      return false;
    }

    if (filters.categoryName) {
      if (textOf(row, ["category"]).trim() !== filters.categoryName) {
        return false;
      }
    }

    if (!matchesTri(isPresentLabel(row.sku), filters.hasSku)) return false;
    if (!matchesTri(isPresentLabel(row.barcode), filters.hasBarcode)) {
      return false;
    }

    if (!matchesTri(productHasRealVariants(row), filters.hasVariants)) {
      return false;
    }

    if (!matchesTri(isPresentLabel(row.taxes), filters.hasTaxes)) return false;
    if (!matchesTri(isPresentLabel(row.modifiers), filters.hasModifiers)) {
      return false;
    }

    if (filters.stockLevel !== "any") {
      const stock = productStockTotal(row);
      if (filters.stockLevel === "with_stock" && !(stock != null && stock > 0)) {
        return false;
      }
      if (filters.stockLevel === "sin_stock" && !(stock != null && stock <= 0)) {
        return false;
      }
      if (
        filters.stockLevel === "bajo" &&
        !(stock != null && stock > 0 && stock < 5)
      ) {
        return false;
      }
    }

    if (filters.storeName) {
      const levels = inventoryLevels(row);
      const hit = levels.some(
        (level) =>
          level.storeName.trim() === filters.storeName &&
          level.inStock != null,
      );
      if (!hit) return false;
    }

    const { min: priceMin, max: priceMax } = productPriceRange(row);
    const minPrice = numOf(filters.minPrice);
    const maxPrice = numOf(filters.maxPrice);
    if (minPrice != null) {
      if (priceMax == null || priceMax < minPrice) return false;
    }
    if (maxPrice != null) {
      if (priceMin == null || priceMin > maxPrice) return false;
    }

    const { min: costMin, max: costMax } = productCostRange(row);
    const minCost = numOf(filters.minCost);
    const maxCost = numOf(filters.maxCost);
    if (minCost != null) {
      if (costMax == null || costMax < minCost) return false;
    }
    if (maxCost != null) {
      if (costMin == null || costMin > maxCost) return false;
    }

    if (
      !matchesTri(Boolean(textOf(row, ["email"]).trim()), filters.hasEmail)
    ) {
      return false;
    }
    if (
      !matchesTri(
        Boolean(textOf(row, ["phoneNumber", "phone", "contact"]).trim()),
        filters.hasPhone,
      )
    ) {
      return false;
    }
    if (!matchesTri(Boolean(row.isOwner), filters.isOwner)) return false;

    const visits = numOf(row.totalVisits);
    const minVisits = numOf(filters.minVisits);
    if (minVisits != null && (visits == null || visits < minVisits)) {
      return false;
    }

    const spent = numOf(row.totalSpent);
    const minSpent = numOf(filters.minSpent);
    const maxSpent = numOf(filters.maxSpent);
    if (minSpent != null && (spent == null || spent < minSpent)) return false;
    if (maxSpent != null && (spent == null || spent > maxSpent)) return false;

    if (
      !matchesTri(
        Boolean(textOf(row, ["customerCode"]).trim()),
        filters.hasCustomerCode,
      )
    ) {
      return false;
    }
    if (
      !matchesTri(
        Boolean(textOf(row, ["contact"]).trim()),
        filters.hasContact,
      )
    ) {
      return false;
    }
    if (
      !matchesTri(
        Boolean(textOf(row, ["website"]).trim()),
        filters.hasWebsite,
      )
    ) {
      return false;
    }
    if (
      !matchesTri(Boolean(textOf(row, ["city"]).trim()), filters.hasCity)
    ) {
      return false;
    }
    const points = numOf(row.totalPoints);
    const minPoints = numOf(filters.minPoints);
    const maxPoints = numOf(filters.maxPoints);
    if (minPoints != null && (points == null || points < minPoints)) {
      return false;
    }
    if (maxPoints != null && (points == null || points > maxPoints)) {
      return false;
    }

    if (filters.discountType) {
      if (String(row.type ?? "") !== filters.discountType) return false;
    }
    const pct = numOf(row.discountPercent);
    const minPct = numOf(filters.minDiscountPct);
    const maxPct = numOf(filters.maxDiscountPct);
    if (minPct != null && (pct == null || pct < minPct)) return false;
    if (maxPct != null && (pct == null || pct > maxPct)) return false;
    if (
      !matchesTri(Boolean(row.restrictedAccess), filters.restrictedAccess)
    ) {
      return false;
    }
    if (filters.discountStoreName) {
      const storesLabel = textOf(row, ["stores"]).trim();
      const ids = Array.isArray(row.storeExternalIds)
        ? (row.storeExternalIds as unknown[]).map(String)
        : [];
      const needle = filters.discountStoreName.trim();
      const matchLabel =
        storesLabel === needle ||
        storesLabel
          .split(",")
          .map((s) => s.trim())
          .includes(needle);
      // Empty stores = available in all (official default)
      const matchAll = ids.length === 0 && storesLabel === "Todas";
      if (!matchLabel && !matchAll) return false;
    }

    // Recibos use totalMoney; Órdenes use total (handled in BO block below).
    if (resource === "recibos") {
      const total = numOf(row.totalMoney ?? row.total);
      const minTotal = numOf(filters.minTotal);
      const maxTotal = numOf(filters.maxTotal);
      if (minTotal != null && (total == null || total < minTotal)) return false;
      if (maxTotal != null && (total == null || total > maxTotal)) return false;
      if (
        !matchesDateRange(row.receiptDate, filters.dateFrom, filters.dateTo)
      ) {
        return false;
      }
      if (filters.receiptType) {
        if (String(row.receiptType ?? "") !== filters.receiptType) return false;
      }
      if (filters.receiptStoreName) {
        if (textOf(row, ["store"]).trim() !== filters.receiptStoreName) {
          return false;
        }
      }
      if (
        !matchesTri(
          Boolean(textOf(row, ["customer"]).trim()),
          filters.hasReceiptCustomer,
        )
      ) {
        return false;
      }
      const disc = numOf(row.totalDiscount);
      if (
        !matchesTri(
          disc != null && disc > 0,
          filters.hasReceiptDiscount,
        )
      ) {
        return false;
      }
    }

    if (
      resource === "ordenes_compra" ||
      resource === "ajustes_stock" ||
      resource === "recuentos" ||
      resource === "ponche_horas"
    ) {
      const dateVal =
        row.fecha ?? row.entrada ?? row.documentDate ?? row.clockInAt ?? row.salida;
      if (!matchesDateRange(dateVal, filters.dateFrom, filters.dateTo)) {
        return false;
      }
      if (filters.shiftStoreName) {
        if (textOf(row, ["tienda", "store"]).trim() !== filters.shiftStoreName) {
          return false;
        }
      }
      // Stock adjustments have no status in Loyverse BO.
      if (filters.boStatus && resource !== "ajustes_stock") {
        const st = textOf(row, ["estado", "status"]).trim();
        if (st !== filters.boStatus) return false;
      }
      if (filters.boReason) {
        const reason = textOf(row, ["motivo", "reason"]).trim();
        if (reason !== filters.boReason) return false;
      }
      if (filters.boEmployeeName) {
        const emp = textOf(row, ["empleado", "merchant", "employeeName"]).trim();
        if (emp !== filters.boEmployeeName) return false;
      }
      if (resource === "ordenes_compra") {
        if (filters.boSupplier) {
          const supplier = textOf(row, [
            "proveedor",
            "supplier",
            "supplierName",
          ]).trim();
          if (supplier !== filters.boSupplier) return false;
        }
      }
      if (
        resource === "ordenes_compra" ||
        resource === "ajustes_stock" ||
        resource === "recuentos"
      ) {
        // Totals already stored in monetary units (cents÷100 on ingest).
        const total = numOf(row.total ?? row.totalAmount);
        const minTotal = numOf(filters.minTotal);
        const maxTotal = numOf(filters.maxTotal);
        if (minTotal != null && (total == null || total < minTotal)) {
          return false;
        }
        if (maxTotal != null && (total == null || total > maxTotal)) {
          return false;
        }
      }
      if (resource === "ponche_horas") {
        const opened =
          row.abierto === "Abierto" ||
          row.isOpened === true ||
          String(row.abierto).toLowerCase() === "abierto";
        if (!matchesTri(opened, filters.boOpened)) return false;
      }
    }

    if (resource === "gastos") {
      // Templates (Recurrentes view) have frecuencia, not a movement fecha.
      // Date and estado filters apply to Movimientos only.
      const isTemplate = Boolean(row.frecuencia ?? row.frequency);
      if (
        !isTemplate &&
        !matchesDateRange(row.fecha, filters.dateFrom, filters.dateTo)
      ) {
        return false;
      }
      if (filters.expenseCategory) {
        if (textOf(row, ["categoria", "category"]).trim() !== filters.expenseCategory) {
          return false;
        }
      }
      if (filters.expensePaymentMethod) {
        if (
          textOf(row, ["metodoPago", "paymentMethod"]).trim() !==
          filters.expensePaymentMethod
        ) {
          return false;
        }
      }
      if (!isTemplate && filters.expenseStatus) {
        if (textOf(row, ["estado", "status"]).trim() !== filters.expenseStatus) {
          return false;
        }
      }
      const total = numOf(row.monto ?? row.amount);
      const minTotal = numOf(filters.minTotal);
      const maxTotal = numOf(filters.maxTotal);
      if (minTotal != null && (total == null || total < minTotal)) return false;
      if (maxTotal != null && (total == null || total > maxTotal)) return false;
    }

    if (resource === "socios") {
      if (filters.partnerStatus) {
        if (
          textOf(row, ["estado", "status"]).trim().toLowerCase() !==
          filters.partnerStatus.trim().toLowerCase()
        ) {
          return false;
        }
      }
      const email = textOf(row, ["email"]);
      const phone = textOf(row, ["telefono", "phone"]);
      const hasEmail = Boolean(email && email !== "—");
      const hasPhone = Boolean(phone && phone !== "—");
      if (!matchesTri(hasEmail, filters.hasEmail)) return false;
      if (!matchesTri(hasPhone, filters.hasPhone)) return false;
    }

    if (resource === "nomina") {
      // Period overlap with filter window (by period end / start dates).
      if (filters.dateFrom || filters.dateTo) {
        const start = rowDateKey(row.periodoInicio ?? row.periodStart);
        const end = rowDateKey(row.periodoFin ?? row.periodEnd);
        if (!start || !end) return false;
        if (filters.dateFrom && end < filters.dateFrom) return false;
        if (filters.dateTo && start > filters.dateTo) return false;
      }
      if (filters.payrollEmployeeName) {
        if (
          textOf(row, ["empleado", "employeeName"]).trim() !==
          filters.payrollEmployeeName
        ) {
          return false;
        }
      }
      if (filters.payrollStatus) {
        if (
          textOf(row, ["estado", "status"]).trim().toLowerCase() !==
          filters.payrollStatus.trim().toLowerCase()
        ) {
          return false;
        }
      }
    }

    if (resource === "nomina_fija" || resource === "gastos_personal") {
      const fixed = resource === "nomina_fija";
      const exact = (want: string, key: string) =>
        !want || textOf(row, [key]).trim() === want;
      if (!exact(filters.payrollEmployeeName, "empleado")) return false;
      if (!exact(filters.payrollStatus, "estado")) return false;
      if (!exact(filters.payrollFrequency, "frecuencia")) return false;
      if (!exact(filters.expensePaymentMethod, "metodoPago")) return false;
      if (!fixed) {
        if (!exact(filters.expenseCategory, "categoria")) return false;
        if (
          !staffExpenseInRange(
            textOf(row, ["frecuencia"]),
            row.fecha,
            filters.dateFrom,
            filters.dateTo,
          )
        ) {
          return false;
        }
      }
      const total = numOf(fixed ? row.salarioBase : row.monto);
      const minTotal = numOf(filters.minTotal);
      const maxTotal = numOf(filters.maxTotal);
      if (minTotal != null && (total == null || total < minTotal)) return false;
      if (maxTotal != null && (total == null || total > maxTotal)) return false;
    }

    if (resource === "turnos") {
      if (!matchesDateRange(row.openedAt, filters.dateFrom, filters.dateTo)) {
        return false;
      }
      const closed = Boolean(row.closedAt) || row.estado === "Cerrado";
      if (!matchesTri(closed, filters.shiftClosed)) return false;
      if (filters.shiftStoreName) {
        if (textOf(row, ["store"]).trim() !== filters.shiftStoreName) {
          return false;
        }
      }
      const net = numOf(row.netSales);
      const minNet = numOf(filters.minNetSales);
      const maxNet = numOf(filters.maxNetSales);
      if (minNet != null && (net == null || net < minNet)) return false;
      if (maxNet != null && (net == null || net > maxNet)) return false;
      const cash = numOf(row.actualCash);
      const minCash = numOf(filters.minActualCash);
      const maxCash = numOf(filters.maxActualCash);
      if (minCash != null && (cash == null || cash < minCash)) return false;
      if (maxCash != null && (cash == null || cash > maxCash)) return false;
      const descuadre = numOf(row.descuadre);
      const hasDiff = descuadre != null && descuadre !== 0;
      if (!matchesTri(hasDiff, filters.hasDescuadre)) return false;
    }

    return true;
  });
}

function Section({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section>
      <h3 className="text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
        {title}
      </h3>
      <div className="mt-2 space-y-3">{children}</div>
    </section>
  );
}

function TriField({
  label,
  value,
  onChange,
  yesLabel = "Sí",
  noLabel = "No",
}: {
  label: string;
  value: TriState;
  onChange: (v: TriState) => void;
  yesLabel?: string;
  noLabel?: string;
}) {
  const options: { id: TriState; label: string }[] = [
    { id: "any", label: "Cualquiera" },
    { id: "yes", label: yesLabel },
    { id: "no", label: noLabel },
  ];
  return (
    <fieldset>
      <legend className="text-sm">{label}</legend>
      <div className="mt-1.5 grid grid-cols-3 gap-1.5">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={cn(
              "rounded-md border px-2 py-1.5 text-xs transition-colors",
              value === o.id
                ? "border-[var(--foreground)] bg-[var(--muted)]/50 text-[var(--foreground)]"
                : "border-[var(--border)] text-[var(--muted-foreground)] hover:bg-[var(--muted)]/30",
            )}
          >
            {o.label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}

function NumberField({
  label,
  value,
  onChange,
  placeholder,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="block text-sm">
      {label}
      <input
        type="number"
        inputMode="decimal"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-[var(--border)] bg-transparent px-3 py-2 text-sm"
      />
    </label>
  );
}

function DateField({
  label,
  value,
  onChange,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="block text-sm">
      {label}
      <input
        type="date"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
      />
    </label>
  );
}

function SelectField({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  options: { value: string; label: string }[];
}) {
  return (
    <label className="block text-sm">
      {label}
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="mt-1 w-full rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)]"
      >
        {options.map((o) => (
          <option key={o.value || "any"} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function DatosFilterDrawer(props: {
  open: boolean;
  resource: ResourceId;
  resourceLabel: string;
  draft: DatosFilters;
  onDraftChange: (next: DatosFilters) => void;
  onApply: () => void;
  onClear: () => void;
  onClose: () => void;
  filterOptions?: DatosFilterOptions;
  /** Egresos Recurrentes hides the movement date range. */
  gastosView?: "movimientos" | "recurrentes";
}) {
  const {
    open,
    resource,
    resourceLabel,
    draft,
    onDraftChange,
    onApply,
    onClear,
    onClose,
    filterOptions,
    gastosView,
  } = props;
  if (!open) return null;

  function set<K extends keyof DatosFilters>(key: K, value: DatosFilters[K]) {
    onDraftChange({ ...draft, [key]: value });
  }

  const categoryOptions = [
    { value: "", label: "Cualquiera" },
    ...(filterOptions?.categories ?? []).map((c) => ({
      value: c,
      label: c,
    })),
  ];
  const storeOptions = [
    { value: "", label: "Cualquiera" },
    ...(filterOptions?.stores ?? []).map((s) => ({
      value: s,
      label: s,
    })),
  ];

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button
        type="button"
        className="absolute inset-0 bg-black/45"
        aria-label="Cerrar filtros"
        onClick={onClose}
      />
      <aside
        className="relative z-10 flex h-full w-full max-w-md flex-col border-l border-[var(--border)] bg-[var(--background)] shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="datos-filtros-title"
      >
        <div className="flex items-center justify-between border-b border-[var(--border)] px-4 py-3">
          <div>
            <h2
              id="datos-filtros-title"
              className="font-[family-name:var(--font-display)] text-lg"
            >
              Filtros
            </h2>
            <p className="text-xs text-[var(--muted-foreground)]">
              {resourceLabel} · combina varios criterios
            </p>
          </div>
          <button
            type="button"
            className="inline-flex size-8 items-center justify-center rounded-md hover:bg-[var(--muted)]"
            onClick={onClose}
            aria-label="Cerrar"
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-4 py-4">
          {resourceSupportsSoftDelete(resource) ? (
            <Section title="Registros eliminados">
              <label className="flex cursor-pointer items-start gap-3 rounded-md border border-[var(--border)] px-3 py-3 text-sm">
                <input
                  type="checkbox"
                  className="mt-0.5"
                  checked={draft.showDeleted}
                  onChange={(e) => set("showDeleted", e.target.checked)}
                />
                <span>
                  <span className="block font-medium">
                    Mostrar eliminados
                  </span>
                  <span className="mt-0.5 block text-[11px] text-[var(--muted-foreground)]">
                    Por defecto están ocultos. Si los muestras, aparecen con
                    la etiqueta «Eliminado».
                  </span>
                </span>
              </label>
            </Section>
          ) : null}

          {(resource === "productos" ||
            resource === "categorias" ||
            resource === "clientes" ||
            resource === "empleados" ||
            resource === "proveedores" ||
            resource === "descuentos" ||
            resource === "modificadores" ||
            resource === "tipos_pago" ||
            resource === "impuestos" ||
            resource === "dispositivos_pos" ||
            resource === "tiendas") && (
            <Section title="Identidad">
              <TriField
                label="Nombre / título"
                value={draft.hasName}
                onChange={(v) => set("hasName", v)}
                yesLabel="Con nombre"
                noLabel="Sin nombre"
              />
              {resource === "productos" && (
                <TriField
                  label="Descripción"
                  value={draft.hasDescription}
                  onChange={(v) => set("hasDescription", v)}
                  yesLabel="Con texto"
                  noLabel="Vacía"
                />
              )}
              {resource === "productos" && (
                <>
                  <TriField
                    label="SKU"
                    value={draft.hasSku}
                    onChange={(v) => set("hasSku", v)}
                    yesLabel="Con SKU"
                    noLabel="Sin SKU"
                  />
                  <TriField
                    label="Código de barras"
                    value={draft.hasBarcode}
                    onChange={(v) => set("hasBarcode", v)}
                    yesLabel="Con barcode"
                    noLabel="Sin barcode"
                  />
                </>
              )}
              {resource === "categorias" && (
                <TriField
                  label="Color"
                  value={draft.hasColor}
                  onChange={(v) => set("hasColor", v)}
                  yesLabel="Con color"
                  noLabel="Sin color"
                />
              )}
            </Section>
          )}

          {resource === "productos" && (
            <>
              <Section title="Catálogo">
                <TriField
                  label="Control de stock"
                  value={draft.trackStock}
                  onChange={(v) => set("trackStock", v)}
                  yesLabel="Activo"
                  noLabel="Inactivo"
                />
                <TriField
                  label="Categoría asignada"
                  value={draft.hasCategory}
                  onChange={(v) => set("hasCategory", v)}
                  yesLabel="Con categoría"
                  noLabel="Sin categoría"
                />
                <SelectField
                  label="Categoría (nombre)"
                  value={draft.categoryName}
                  onChange={(v) => set("categoryName", v)}
                  options={categoryOptions}
                />
                <TriField
                  label="Variantes reales"
                  value={draft.hasVariants}
                  onChange={(v) => set("hasVariants", v)}
                  yesLabel="Multi / opciones"
                  noLabel="Producto simple"
                />
                <TriField
                  label="Impuestos"
                  value={draft.hasTaxes}
                  onChange={(v) => set("hasTaxes", v)}
                  yesLabel="Con impuestos"
                  noLabel="Sin impuestos"
                />
                <TriField
                  label="Modificadores"
                  value={draft.hasModifiers}
                  onChange={(v) => set("hasModifiers", v)}
                  yesLabel="Con mods"
                  noLabel="Sin mods"
                />
              </Section>
              <Section title="Inventario, precio y costo">
                <SelectField
                  label="Nivel de stock"
                  value={draft.stockLevel}
                  onChange={(v) =>
                    set("stockLevel", v as DatosFilters["stockLevel"])
                  }
                  options={[
                    { value: "any", label: "Cualquiera" },
                    { value: "with_stock", label: "Con existencias" },
                    { value: "sin_stock", label: "Sin existencias" },
                    { value: "bajo", label: "Stock bajo (< 5)" },
                  ]}
                />
                <SelectField
                  label="Tienda (inventario)"
                  value={draft.storeName}
                  onChange={(v) => set("storeName", v)}
                  options={storeOptions}
                />
                <div className="grid grid-cols-2 gap-3">
                  <NumberField
                    label="Precio mínimo"
                    value={draft.minPrice}
                    onChange={(v) => set("minPrice", v)}
                    placeholder="0"
                  />
                  <NumberField
                    label="Precio máximo"
                    value={draft.maxPrice}
                    onChange={(v) => set("maxPrice", v)}
                    placeholder="—"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <NumberField
                    label="Costo mínimo"
                    value={draft.minCost}
                    onChange={(v) => set("minCost", v)}
                    placeholder="0"
                  />
                  <NumberField
                    label="Costo máximo"
                    value={draft.maxCost}
                    onChange={(v) => set("maxCost", v)}
                    placeholder="—"
                  />
                </div>
              </Section>
            </>
          )}

          {(resource === "clientes" ||
            resource === "empleados" ||
            resource === "proveedores") && (
            <Section title="Contacto">
              <TriField
                label="Email"
                value={draft.hasEmail}
                onChange={(v) => set("hasEmail", v)}
                yesLabel="Con email"
                noLabel="Sin email"
              />
              {(resource === "clientes" || resource === "proveedores") && (
                <TriField
                  label="Teléfono"
                  value={draft.hasPhone}
                  onChange={(v) => set("hasPhone", v)}
                  yesLabel="Con teléfono"
                  noLabel="Sin teléfono"
                />
              )}
              {resource === "proveedores" && (
                <>
                  <TriField
                    label="Persona de contacto"
                    value={draft.hasContact}
                    onChange={(v) => set("hasContact", v)}
                    yesLabel="Con contacto"
                    noLabel="Sin contacto"
                  />
                  <TriField
                    label="Sitio web"
                    value={draft.hasWebsite}
                    onChange={(v) => set("hasWebsite", v)}
                    yesLabel="Con web"
                    noLabel="Sin web"
                  />
                  <TriField
                    label="Ciudad"
                    value={draft.hasCity}
                    onChange={(v) => set("hasCity", v)}
                    yesLabel="Con ciudad"
                    noLabel="Sin ciudad"
                  />
                </>
              )}
              {resource === "empleados" && (
                <TriField
                  label="Propietario"
                  value={draft.isOwner}
                  onChange={(v) => set("isOwner", v)}
                  yesLabel="Es owner"
                  noLabel="No es owner"
                />
              )}
            </Section>
          )}

          {resource === "clientes" && (
            <Section title="Actividad y puntos">
              <TriField
                label="Código de cliente"
                value={draft.hasCustomerCode}
                onChange={(v) => set("hasCustomerCode", v)}
                yesLabel="Con código"
                noLabel="Sin código"
              />
              <NumberField
                label="Visitas mínimas"
                value={draft.minVisits}
                onChange={(v) => set("minVisits", v)}
                placeholder="0"
              />
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Gasto mínimo"
                  value={draft.minSpent}
                  onChange={(v) => set("minSpent", v)}
                />
                <NumberField
                  label="Gasto máximo"
                  value={draft.maxSpent}
                  onChange={(v) => set("maxSpent", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Puntos mínimos"
                  value={draft.minPoints}
                  onChange={(v) => set("minPoints", v)}
                />
                <NumberField
                  label="Puntos máximos"
                  value={draft.maxPoints}
                  onChange={(v) => set("maxPoints", v)}
                />
              </div>
            </Section>
          )}

          {resource === "descuentos" && (
            <Section title="Descuento">
              <SelectField
                label="Tipo"
                value={draft.discountType}
                onChange={(v) => set("discountType", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  { value: "FIXED_PERCENT", label: "Porcentaje fijo" },
                  { value: "FIXED_AMOUNT", label: "Monto fijo" },
                  { value: "VARIABLE_PERCENT", label: "Porcentaje variable" },
                  { value: "VARIABLE_AMOUNT", label: "Monto variable" },
                  { value: "DISCOUNT_BY_POINTS", label: "Por puntos" },
                ]}
              />
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="% mínimo"
                  value={draft.minDiscountPct}
                  onChange={(v) => set("minDiscountPct", v)}
                />
                <NumberField
                  label="% máximo"
                  value={draft.maxDiscountPct}
                  onChange={(v) => set("maxDiscountPct", v)}
                />
              </div>
              <TriField
                label="Acceso restringido"
                value={draft.restrictedAccess}
                onChange={(v) => set("restrictedAccess", v)}
                yesLabel="Con PIN"
                noLabel="Sin PIN"
              />
              <SelectField
                label="Tienda"
                value={draft.discountStoreName}
                onChange={(v) => set("discountStoreName", v)}
                options={storeOptions}
              />
            </Section>
          )}

          {resource === "recibos" && (
            <>
              <Section title="Fecha">
                <div className="grid grid-cols-2 gap-3">
                  <DateField
                    label="Desde"
                    value={draft.dateFrom}
                    onChange={(v) => set("dateFrom", v)}
                  />
                  <DateField
                    label="Hasta"
                    value={draft.dateTo}
                    onChange={(v) => set("dateTo", v)}
                  />
                </div>
                <p className="text-[11px] text-[var(--muted-foreground)]">
                  Según la fecha del recibo.
                </p>
              </Section>
              <Section title="Recibo">
                <SelectField
                  label="Tipo"
                  value={draft.receiptType}
                  onChange={(v) => set("receiptType", v)}
                  options={[
                    { value: "", label: "Cualquiera" },
                    { value: "SALE", label: "Venta" },
                    { value: "REFUND", label: "Reembolso" },
                  ]}
                />
                <SelectField
                  label="Tienda"
                  value={draft.receiptStoreName}
                  onChange={(v) => set("receiptStoreName", v)}
                  options={storeOptions}
                />
                <TriField
                  label="Cliente"
                  value={draft.hasReceiptCustomer}
                  onChange={(v) => set("hasReceiptCustomer", v)}
                  yesLabel="Con cliente"
                  noLabel="Sin cliente"
                />
                <TriField
                  label="Descuento"
                  value={draft.hasReceiptDiscount}
                  onChange={(v) => set("hasReceiptDiscount", v)}
                  yesLabel="Con descuento"
                  noLabel="Sin descuento"
                />
              </Section>
              <Section title="Importe">
                <div className="grid grid-cols-2 gap-3">
                  <NumberField
                    label="Total mínimo"
                    value={draft.minTotal}
                    onChange={(v) => set("minTotal", v)}
                  />
                  <NumberField
                    label="Total máximo"
                    value={draft.maxTotal}
                    onChange={(v) => set("maxTotal", v)}
                  />
                </div>
              </Section>
            </>
          )}

          {(resource === "ordenes_compra" ||
            resource === "ajustes_stock" ||
            resource === "recuentos" ||
            resource === "ponche_horas") && (
            <Section title="Back Office">
              <div className="grid grid-cols-2 gap-3">
                <DateField
                  label="Desde"
                  value={draft.dateFrom}
                  onChange={(v) => set("dateFrom", v)}
                />
                <DateField
                  label="Hasta"
                  value={draft.dateTo}
                  onChange={(v) => set("dateTo", v)}
                />
              </div>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Por defecto: mes calendario actual (America/Caracas).
              </p>
              <SelectField
                label="Tienda"
                value={draft.shiftStoreName}
                onChange={(v) => set("shiftStoreName", v)}
                options={storeOptions}
              />
              {(resource === "ordenes_compra" ||
                resource === "recuentos") && (
                <SelectField
                  label="Estado"
                  value={draft.boStatus}
                  onChange={(v) => set("boStatus", v)}
                  options={[
                    { value: "", label: "Cualquiera" },
                    ...(filterOptions?.statuses ?? []).map((s) => ({
                      value: s,
                      label: s,
                    })),
                  ]}
                />
              )}
              {resource === "ajustes_stock" && (
                <SelectField
                  label="Motivo"
                  value={draft.boReason}
                  onChange={(v) => set("boReason", v)}
                  options={[
                    { value: "", label: "Cualquiera" },
                    ...(filterOptions?.reasons ?? []).map((s) => ({
                      value: s,
                      label: s,
                    })),
                  ]}
                />
              )}
              {(resource === "ordenes_compra" ||
                resource === "recuentos" ||
                resource === "ponche_horas") && (
                <SelectField
                  label={
                    resource === "recuentos"
                      ? "Empleado responsable"
                      : "Empleado"
                  }
                  value={draft.boEmployeeName}
                  onChange={(v) => set("boEmployeeName", v)}
                  options={[
                    { value: "", label: "Cualquiera" },
                    ...(filterOptions?.employees ?? []).map((s) => ({
                      value: s,
                      label: s,
                    })),
                  ]}
                />
              )}
              {resource === "ordenes_compra" && (
                <SelectField
                  label="Proveedor"
                  value={draft.boSupplier}
                  onChange={(v) => set("boSupplier", v)}
                  options={[
                    { value: "", label: "Cualquiera" },
                    ...(filterOptions?.suppliers ?? []).map((s) => ({
                      value: s,
                      label: s,
                    })),
                  ]}
                />
              )}
              {(resource === "ordenes_compra" ||
                resource === "ajustes_stock" ||
                resource === "recuentos") && (
                <div className="grid grid-cols-2 gap-3">
                  <NumberField
                    label="Total mínimo"
                    value={draft.minTotal}
                    onChange={(v) => set("minTotal", v)}
                  />
                  <NumberField
                    label="Total máximo"
                    value={draft.maxTotal}
                    onChange={(v) => set("maxTotal", v)}
                  />
                </div>
              )}
              {resource === "ponche_horas" && (
                <TriField
                  label="Reloj"
                  value={draft.boOpened}
                  onChange={(v) => set("boOpened", v)}
                  yesLabel="Abierto"
                  noLabel="Cerrado"
                />
              )}
            </Section>
          )}

          {resource === "gastos" && (
            <Section title="Egresos">
              {gastosView !== "recurrentes" ? (
                <div className="grid grid-cols-2 gap-3">
                  <DateField
                    label="Desde"
                    value={draft.dateFrom}
                    onChange={(v) => set("dateFrom", v)}
                  />
                  <DateField
                    label="Hasta"
                    value={draft.dateTo}
                    onChange={(v) => set("dateTo", v)}
                  />
                </div>
              ) : null}
              <SelectField
                label="Categoría"
                value={draft.expenseCategory}
                onChange={(v) => set("expenseCategory", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  { value: "general", label: "General" },
                  { value: "alquiler", label: "Alquiler" },
                  { value: "servicios", label: "Servicios" },
                  { value: "nomina", label: "Nómina" },
                  { value: "proveedores", label: "Proveedores" },
                  { value: "transporte", label: "Transporte" },
                  { value: "marketing", label: "Marketing" },
                  { value: "impuestos", label: "Impuestos" },
                  { value: "mantenimiento", label: "Mantenimiento" },
                  { value: "otros", label: "Otros" },
                ]}
              />
              <SelectField
                label="Método de pago"
                value={draft.expensePaymentMethod}
                onChange={(v) => set("expensePaymentMethod", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  { value: "efectivo", label: "Efectivo" },
                  { value: "transferencia", label: "Transferencia" },
                  { value: "tarjeta", label: "Tarjeta" },
                  { value: "cheque", label: "Cheque" },
                  { value: "otro", label: "Otro" },
                ]}
              />
              <SelectField
                label="Estado"
                value={draft.expenseStatus}
                onChange={(v) => set("expenseStatus", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  { value: "pendiente", label: "Pendiente" },
                  { value: "pagado", label: "Pagado" },
                  { value: "programado", label: "Programado" },
                  { value: "anulado", label: "Anulado" },
                ]}
              />
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Monto mínimo"
                  value={draft.minTotal}
                  onChange={(v) => set("minTotal", v)}
                />
                <NumberField
                  label="Monto máximo"
                  value={draft.maxTotal}
                  onChange={(v) => set("maxTotal", v)}
                />
              </div>
            </Section>
          )}

          {resource === "socios" && (
            <Section title="Socios">
              <SelectField
                label="Estado"
                value={draft.partnerStatus}
                onChange={(v) => set("partnerStatus", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  { value: "activo", label: "Activo" },
                  { value: "inactivo", label: "Inactivo" },
                ]}
              />
              <TriField
                label="Tiene email"
                value={draft.hasEmail}
                onChange={(v) => set("hasEmail", v)}
              />
              <TriField
                label="Tiene teléfono"
                value={draft.hasPhone}
                onChange={(v) => set("hasPhone", v)}
              />
            </Section>
          )}

          {resource === "nomina" && (
            <Section title="Nómina">
              <div className="grid grid-cols-2 gap-3">
                <DateField
                  label="Desde"
                  value={draft.dateFrom}
                  onChange={(v) => set("dateFrom", v)}
                />
                <DateField
                  label="Hasta"
                  value={draft.dateTo}
                  onChange={(v) => set("dateTo", v)}
                />
              </div>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Filtra por solapamiento con el período de la nómina.
              </p>
              <SelectField
                label="Empleado"
                value={draft.payrollEmployeeName}
                onChange={(v) => set("payrollEmployeeName", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  ...(filterOptions?.employees ?? []).map((s) => ({
                    value: s,
                    label: s,
                  })),
                ]}
              />
              <SelectField
                label="Estado"
                value={draft.payrollStatus}
                onChange={(v) => set("payrollStatus", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  { value: "pendiente", label: "Pendiente" },
                  { value: "pagado", label: "Pagado" },
                ]}
              />
            </Section>
          )}

          {(resource === "nomina_fija" || resource === "gastos_personal") && (
            <Section
              title={
                resource === "nomina_fija"
                  ? "Nómina fija"
                  : "Gastos de personal"
              }
            >
              {resource === "gastos_personal" && (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <DateField
                      label="Desde"
                      value={draft.dateFrom}
                      onChange={(v) => set("dateFrom", v)}
                    />
                    <DateField
                      label="Hasta"
                      value={draft.dateTo}
                      onChange={(v) => set("dateTo", v)}
                    />
                  </div>
                  <p className="text-[11px] text-[var(--muted-foreground)]">
                    Gastos únicos por su fecha; recurrentes si algún pago cae
                    en el rango.
                  </p>
                </>
              )}
              <SelectField
                label="Empleado"
                value={draft.payrollEmployeeName}
                onChange={(v) => set("payrollEmployeeName", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  ...(filterOptions?.employees ?? []).map((s) => ({
                    value: s,
                    label: s,
                  })),
                ]}
              />
              {resource === "gastos_personal" && (
                <SelectField
                  label="Categoría"
                  value={draft.expenseCategory}
                  onChange={(v) => set("expenseCategory", v)}
                  options={[
                    { value: "", label: "Cualquiera" },
                    ...STAFF_EXPENSE_CATEGORIES,
                  ]}
                />
              )}
              <SelectField
                label="Frecuencia"
                value={draft.payrollFrequency}
                onChange={(v) => set("payrollFrequency", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  ...frequencyOptions(
                    resource === "nomina_fija"
                      ? FIXED_PAYROLL_FREQUENCIES
                      : STAFF_EXPENSE_FREQUENCIES,
                  ),
                ]}
              />
              {(resource === "nomina_fija" ||
                resource === "gastos_personal") && (
                <SelectField
                  label="Método de pago"
                  value={draft.expensePaymentMethod}
                  onChange={(v) => set("expensePaymentMethod", v)}
                  options={[
                    { value: "", label: "Cualquiera" },
                    ...PAYROLL_PAYMENT_METHODS,
                  ]}
                />
              )}
              <SelectField
                label="Estado"
                value={draft.payrollStatus}
                onChange={(v) => set("payrollStatus", v)}
                options={[
                  { value: "", label: "Cualquiera" },
                  ...statusOptions(
                    resource === "nomina_fija"
                      ? RECURRING_STATUSES
                      : STAFF_EXPENSE_STATUSES,
                  ),
                ]}
              />
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label={
                    resource === "nomina_fija"
                      ? "Salario mínimo"
                      : "Monto mínimo"
                  }
                  value={draft.minTotal}
                  onChange={(v) => set("minTotal", v)}
                />
                <NumberField
                  label={
                    resource === "nomina_fija"
                      ? "Salario máximo"
                      : "Monto máximo"
                  }
                  value={draft.maxTotal}
                  onChange={(v) => set("maxTotal", v)}
                />
              </div>
            </Section>
          )}

          {resource === "turnos" && (
            <Section title="Turno">
              <div className="grid grid-cols-2 gap-3">
                <DateField
                  label="Desde"
                  value={draft.dateFrom}
                  onChange={(v) => set("dateFrom", v)}
                />
                <DateField
                  label="Hasta"
                  value={draft.dateTo}
                  onChange={(v) => set("dateTo", v)}
                />
              </div>
              <p className="text-[11px] text-[var(--muted-foreground)]">
                Según la fecha de apertura del turno.
              </p>
              <TriField
                label="Estado"
                value={draft.shiftClosed}
                onChange={(v) => set("shiftClosed", v)}
                yesLabel="Cerrado"
                noLabel="Abierto"
              />
              <SelectField
                label="Tienda"
                value={draft.shiftStoreName}
                onChange={(v) => set("shiftStoreName", v)}
                options={storeOptions}
              />
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Ventas netas mín."
                  value={draft.minNetSales}
                  onChange={(v) => set("minNetSales", v)}
                />
                <NumberField
                  label="Ventas netas máx."
                  value={draft.maxNetSales}
                  onChange={(v) => set("maxNetSales", v)}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <NumberField
                  label="Efectivo real mín."
                  value={draft.minActualCash}
                  onChange={(v) => set("minActualCash", v)}
                />
                <NumberField
                  label="Efectivo real máx."
                  value={draft.maxActualCash}
                  onChange={(v) => set("maxActualCash", v)}
                />
              </div>
              <TriField
                label="Descuadre de caja"
                value={draft.hasDescuadre}
                onChange={(v) => set("hasDescuadre", v)}
                yesLabel="Con descuadre"
                noLabel="Cuadrado"
              />
            </Section>
          )}
        </div>

        <div className="flex flex-wrap gap-2 border-t border-[var(--border)] px-4 py-3">
          <Button type="button" onClick={onApply}>
            Aplicar filtros
          </Button>
          <Button type="button" variant="outline" onClick={onClear}>
            Limpiar
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancelar
          </Button>
        </div>
      </aside>
    </div>
  );
}
