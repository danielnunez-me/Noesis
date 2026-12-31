"use client";

import {
  Suspense,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Columns3,
  ListPlus,
  ListFilter,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  SETTINGS_CONTENT_TOP,
  SETTINGS_PAGE_HEADER,
  SETTINGS_SUBTITLE,
} from "@/components/settings/settings-chrome";
import {
  applyDatosFilters,
  collectBoFilterOptions,
  collectDescuentosFilterOptions,
  collectProductosFilterOptions,
  collectRecibosFilterOptions,
  collectTurnosFilterOptions,
  countActiveDatosFilters,
  currentMonthDateRange,
  currentMonthFullDateRange,
  DatosFilterDrawer,
  defaultDatosFiltersForResource,
  EMPTY_DATOS_FILTERS,
  lastMonthDateRange,
  ymdCaracas,
  type DatosFilters,
} from "@/components/settings/datos-filter-drawer";
import { DatosDeleteDialog } from "@/components/settings/datos-delete-dialog";
import { DatosEditDrawer } from "@/components/settings/datos-edit-drawer";
import { DatosBoDrawer } from "@/components/settings/datos-bo-drawer";
import { DatosEmployeeDrawer } from "@/components/settings/datos-employee-drawer";
import { DatosExpenseDrawer } from "@/components/settings/datos-expense-drawer";
import {
  DatosExtractExpenses,
  importMessage,
} from "@/components/settings/datos-extract-expenses";
import type { ImportResult } from "@/modules/datos/expense-extraction-store";
import { DatosRecurringDrawer } from "@/components/settings/datos-recurring-drawer";
import { DatosPartnerDrawer } from "@/components/settings/datos-partner-drawer";
import { DatosPayrollDrawer } from "@/components/settings/datos-payroll-drawer";
import { DatosPayrollPlanDrawer } from "@/components/settings/datos-payroll-plan-drawer";
import { staffCategoryLabel } from "@/modules/datos/payroll-plan";
import { DatosReceiptDrawer } from "@/components/settings/datos-receipt-drawer";
import { DatosShiftDrawer } from "@/components/settings/datos-shift-drawer";
import { DatosSubnav } from "@/components/settings/datos-subnav";
import { SettingsTabStrip } from "@/components/settings/settings-tab-strip";
import { cn } from "@/lib/utils";
import {
  canCreateForResource,
  dataOriginLabel,
  writableForResource,
} from "@/modules/datos/edit-specs";

const RESOURCES = [
  { id: "productos", label: "Productos" },
  { id: "categorias", label: "Categorías" },
  { id: "clientes", label: "Clientes" },
  { id: "empleados", label: "Empleados" },
  { id: "proveedores", label: "Proveedores" },
  { id: "descuentos", label: "Descuentos" },
  { id: "modificadores", label: "Modificadores" },
  { id: "tipos_pago", label: "Tipos de pago" },
  { id: "impuestos", label: "Impuestos" },
  { id: "dispositivos_pos", label: "Dispositivos POS" },
  { id: "tiendas", label: "Tiendas" },
  { id: "turnos", label: "Turnos" },
  { id: "recibos", label: "Recibos" },
  { id: "ordenes_compra", label: "Órdenes de compra" },
  { id: "ajustes_stock", label: "Ajuste de stock" },
  { id: "recuentos", label: "Recuentos de Inventario" },
  { id: "ponche_horas", label: "Ponche / Horas" },
  { id: "gastos", label: "Egresos" },
  { id: "socios", label: "Socios" },
  { id: "nomina", label: "Nómina" },
  { id: "nomina_fija", label: "Nómina Fija (Recurrente)" },
  { id: "gastos_personal", label: "Gastos de Personal" },
] as const;

type ResourceId = (typeof RESOURCES)[number]["id"];

const ARTICULOS_SUBS = [
  { id: "productos", label: "Productos" },
  { id: "categorias", label: "Categorías" },
  { id: "descuentos", label: "Descuentos" },
  { id: "modificadores", label: "Modificadores" },
] as const;

type ArticulosSubId = (typeof ARTICULOS_SUBS)[number]["id"];

const EGRESOS_SUBS = [
  { id: "movimientos", label: "Movimientos" },
  { id: "recurrentes", label: "Recurrentes" },
] as const;

/** Nested Nómina views. Each has its own table resource. */
const NOMINA_SUBS = [
  { id: "movimientos", label: "Movimientos / Pagos", resource: "nomina" },
  { id: "fija", label: "Nómina Fija (Recurrente)", resource: "nomina_fija" },
  {
    id: "gastos_personal",
    label: "Gastos de Personal",
    resource: "gastos_personal",
  },
] as const;

function nominaSubFor(resource: string) {
  return NOMINA_SUBS.find((s) => s.resource === resource);
}

const INVENTARIO_SUBS = [
  { id: "ordenes_compra", label: "Órdenes de compra" },
  { id: "recuentos", label: "Recuentos de inventario" },
  { id: "ajustes_stock", label: "Ajustes de stock" },
  { id: "proveedores", label: "Proveedores" },
] as const;

type InventarioSubId = (typeof INVENTARIO_SUBS)[number]["id"];

const TIENDAS_SUBS = [
  { id: "tiendas", label: "Tiendas" },
  { id: "dispositivos_pos", label: "Dispositivos POS" },
  { id: "tipos_pago", label: "Tipos de pagos" },
  { id: "impuestos", label: "Impuestos" },
  { id: "socios", label: "Socios" },
  { id: "clientes", label: "Clientes" },
] as const;

type TiendasSubId = (typeof TIENDAS_SUBS)[number]["id"];

const ARTICULOS_SUB_IDS = new Set<string>(ARTICULOS_SUBS.map((s) => s.id));
const INVENTARIO_SUB_IDS = new Set<string>(INVENTARIO_SUBS.map((s) => s.id));
const TIENDAS_SUB_IDS = new Set<string>(TIENDAS_SUBS.map((s) => s.id));

const PERSONAL_SUBS = [
  { id: "empleados", label: "Empleados" },
  { id: "nomina", label: "Nómina" },
  { id: "ponche_horas", label: "Ponche / Horas" },
] as const;

type PersonalSubId = (typeof PERSONAL_SUBS)[number]["id"];

const PERSONAL_SUB_IDS = new Set<string>(PERSONAL_SUBS.map((s) => s.id));
const NOMINA_RESOURCE_IDS = new Set<string>(
  NOMINA_SUBS.map((s) => s.resource),
);

const INFORMES_SUBS = [
  { id: "turnos", label: "Turnos" },
  { id: "recibos", label: "Recibos" },
  { id: "gastos", label: "Egresos" },
] as const;

type InformesSubId = (typeof INFORMES_SUBS)[number]["id"];

const INFORMES_SUB_IDS = new Set<string>(INFORMES_SUBS.map((s) => s.id));

/** Top tabs: store setup, catalog, inventory, personal, and reports. */
const TOP_TABS = [
  { id: "tiendas", label: "Configuración de tienda" },
  { id: "articulos", label: "Artículos" },
  { id: "inventario", label: "Administración de inventario" },
  { id: "personal", label: "Personal" },
  { id: "informes", label: "Informes" },
  ...RESOURCES.filter(
    (r) =>
      !ARTICULOS_SUB_IDS.has(r.id) &&
      !INVENTARIO_SUB_IDS.has(r.id) &&
      !TIENDAS_SUB_IDS.has(r.id) &&
      !PERSONAL_SUB_IDS.has(r.id) &&
      !NOMINA_RESOURCE_IDS.has(r.id) &&
      !INFORMES_SUB_IDS.has(r.id),
  ).map((r) => ({
    id: r.id,
    label: r.label,
  })),
];

function isArticulosSub(value: string | null | undefined): value is ArticulosSubId {
  return Boolean(value && ARTICULOS_SUB_IDS.has(value));
}

function isInventarioSub(
  value: string | null | undefined,
): value is InventarioSubId {
  return Boolean(value && INVENTARIO_SUB_IDS.has(value));
}

function isTiendasSub(value: string | null | undefined): value is TiendasSubId {
  return Boolean(value && TIENDAS_SUB_IDS.has(value));
}

function isPersonalSub(
  value: string | null | undefined,
): value is PersonalSubId {
  return Boolean(value && PERSONAL_SUB_IDS.has(value));
}

function isInformesSub(
  value: string | null | undefined,
): value is InformesSubId {
  return Boolean(value && INFORMES_SUB_IDS.has(value));
}

function gastosViewFromSearch(params: {
  get(name: string): string | null;
}): "movimientos" | "recurrentes" {
  return params.get("view") === "recurrentes" ? "recurrentes" : "movimientos";
}

function isResourceId(value: string | null | undefined): value is ResourceId {
  return Boolean(value && RESOURCES.some((r) => r.id === value));
}

/** URL `tab` + `sub` → the table resource. Groups default to their first sub. */
function resourceFromSearch(params: {
  get(name: string): string | null;
}): ResourceId {
  const tab = params.get("tab");
  const sub = params.get("sub");
  if (tab === "articulos" || isArticulosSub(tab)) {
    if (isArticulosSub(sub)) return sub;
    if (isArticulosSub(tab)) return tab;
    return "productos";
  }
  if (tab === "inventario" || isInventarioSub(tab)) {
    if (isInventarioSub(sub)) return sub;
    if (isInventarioSub(tab)) return tab;
    return "ordenes_compra";
  }
  if (tab === "tiendas" || isTiendasSub(tab)) {
    if (isTiendasSub(sub)) return sub;
    if (isTiendasSub(tab) && tab !== "tiendas") return tab;
    return "tiendas";
  }
  if (tab === "personal" || isPersonalSub(tab)) {
    const picked = isPersonalSub(sub)
      ? sub
      : isPersonalSub(tab)
        ? tab
        : "empleados";
    if (picked !== "nomina") return picked;
    const view = params.get("view");
    return NOMINA_SUBS.find((s) => s.id === view)?.resource ?? "nomina";
  }
  if (tab === "informes" || isInformesSub(tab)) {
    if (isInformesSub(sub)) return sub;
    if (isInformesSub(tab)) return tab;
    return "turnos";
  }
  if (
    isResourceId(tab) &&
    !isArticulosSub(tab) &&
    !isInventarioSub(tab) &&
    !isTiendasSub(tab) &&
    !isPersonalSub(tab) &&
    !isInformesSub(tab)
  ) {
    return tab;
  }
  return "productos";
}

function searchForResource(resource: ResourceId): {
  tab: string;
  sub: string | null;
} {
  if (isArticulosSub(resource)) {
    return { tab: "articulos", sub: resource };
  }
  if (isInventarioSub(resource)) {
    return { tab: "inventario", sub: resource };
  }
  if (isTiendasSub(resource)) {
    return { tab: "tiendas", sub: resource };
  }
  if (nominaSubFor(resource)) {
    return { tab: "personal", sub: "nomina" };
  }
  if (isPersonalSub(resource)) {
    return { tab: "personal", sub: resource };
  }
  if (isInformesSub(resource)) {
    return { tab: "informes", sub: resource };
  }
  return { tab: resource, sub: null };
}

function topTabForResource(resource: ResourceId): string {
  if (isTiendasSub(resource)) return "tiendas";
  if (isArticulosSub(resource)) return "articulos";
  if (isInventarioSub(resource)) return "inventario";
  if (isPersonalSub(resource) || nominaSubFor(resource)) return "personal";
  if (isInformesSub(resource)) return "informes";
  return resource;
}

type ProductRow = Record<string, unknown> & {
  variants?: Array<
    Record<string, unknown> & {
      inventory?: Record<string, unknown>[];
    }
  >;
};

type SortDir = "asc" | "desc";

const PAGE_SIZES = [10, 25, 50, 100] as const;
const HIDDEN_KEYS = new Set([
  "raw",
  "meta",
  "variants",
  "variantCount",
  "tenantId",
  "connectionId",
  "hasRealVariants",
  "inventoryByStore",
  "editVariants",
  "categoryExternalId",
  "taxExternalIds",
  "modifierExternalIds",
  "option1Name",
  "option2Name",
  "option3Name",
  "storeExternalIds",
  // Soft-delete shown via row badge/styling, not as a raw column.
  "deletedAt",
  "permanentDeletionAt",
  // Nested BO payloads belong in the detail drawer.
  "lines",
  "landedCosts",
  // Turnos: IDs + nested arrays belong in the detail drawer.
  "storeExternalId",
  "posDeviceExternalId",
  "employeeExternalId",
  "openedByEmployeeExternalId",
  "closedByEmployeeExternalId",
  "taxes",
  "payments",
  "cashMovements",
  // Alias of `pagos` — keep one column only.
  "paymentsLabel",
  // Recibos: IDs + nested arrays belong in the detail drawer.
  "customerExternalId",
  "employeeExternalId",
  "totalDiscounts",
  "totalTaxes",
  "lineItems",
  "receiptType",
  // Recurring projections: flags live in badges / actions, not columns.
  "esProyectado",
  "recurrenteId",
  "occurrenceDate",
  // Nómina Fija schedule anchor; primerPago is the visible first payment.
  "fechaBase",
]);

const PRODUCTOS_COL_ORDER = [
  "name",
  "sku",
  "barcode",
  "category",
  "price",
  "cost",
  "inventory",
  "taxes",
  "modifiers",
  "trackStock",
  "description",
  "updatedAt",
  "deletedAt",
  "externalId",
  "id",
];

/** Official Loyverse Customer fields (display order). */
const CLIENTES_COL_ORDER = [
  "name",
  "customerCode",
  "email",
  "phoneNumber",
  "totalPoints",
  "totalVisits",
  "totalSpent",
  "address",
  "city",
  "region",
  "postalCode",
  "countryCode",
  "note",
  "firstVisit",
  "lastVisit",
  "updatedAt",
  "deletedAt",
  "permanentDeletionAt",
  "externalId",
  "id",
];

/** Official Loyverse Supplier fields (display order). */
const PROVEEDORES_COL_ORDER = [
  "name",
  "contact",
  "email",
  "phoneNumber",
  "website",
  "city",
  "region",
  "address1",
  "address2",
  "postalCode",
  "countryCode",
  "note",
  "updatedAt",
  "deletedAt",
  "externalId",
  "id",
];

/** Official Loyverse Discount fields (display order). */
const DESCUENTOS_COL_ORDER = [
  "name",
  "type",
  "discountPercent",
  "discountAmount",
  "restrictedAccess",
  "stores",
  "updatedAt",
  "deletedAt",
  "externalId",
  "id",
];

/** Official Loyverse Receipt fields (GET /receipts; display order). */
const RECIBOS_COL_ORDER = [
  "receiptNumber",
  "tipo",
  "store",
  "employee",
  "customer",
  "posDevice",
  "receiptDate",
  "totalMoney",
  "totalTax",
  "totalDiscount",
  "tip",
  "surcharge",
  "pagos",
  "diningOption",
  "source",
  "orderName",
  "refundFor",
  "pointsEarned",
  "pointsDeducted",
  "pointsBalance",
  "note",
  "lineCount",
  "cancelledAt",
  "updatedAt",
  "externalId",
  "id",
];

/** Official Loyverse Shift fields (GET /shifts; display order). */
const TURNOS_COL_ORDER = [
  "estado",
  "store",
  "posDevice",
  "openedBy",
  "closedBy",
  "openedAt",
  "closedAt",
  "startingCash",
  "cashPayments",
  "cashRefunds",
  "paidIn",
  "paidOut",
  "expectedCash",
  "actualCash",
  "descuadre",
  "grossSales",
  "refunds",
  "discounts",
  "netSales",
  "tip",
  "surcharge",
  "pagos",
  "paymentsLabel",
  "cashMovementsCount",
  "taxesCount",
  "updatedAt",
  "externalId",
  "id",
];

/** Movimientos / Pagos: fecha, monto, método y estado first. */
const NOMINA_COL_ORDER = [
  "empleado",
  "concepto",
  "fechaPago",
  "totalNeto",
  "metodoPago",
  "estado",
  "periodoInicio",
  "periodoFin",
  "salarioBase",
  "horasExtra",
  "comisiones",
  "bonos",
  "deducciones",
  "notas",
  "updatedAt",
  "id",
];

const NOMINA_DEFAULT_VISIBLE = [
  "empleado",
  "concepto",
  "fechaPago",
  "totalNeto",
  "metodoPago",
  "estado",
];

const GASTOS_MOV_COL_ORDER = [
  "fecha",
  "categoria",
  "concepto",
  "descripcion",
  "proveedor",
  "metodoPago",
  "monto",
  "estado",
  "comprobante",
  "notas",
  "updatedAt",
  "id",
];

const GASTOS_REC_COL_ORDER = [
  "concepto",
  "categoria",
  "monto",
  "frecuencia",
  "intervalo",
  "diaEjecucion",
  "fechaInicio",
  "fechaFin",
  "activo",
  "metodoPago",
  "proveedor",
  "descripcion",
  "notas",
  "ultimaGeneracion",
  "updatedAt",
  "id",
];

/** Per-resource key: noesis-datos-cols:v4:<resourceId> (v4 = turnos pagos/descuadre). */
const COLS_STORAGE_PREFIX = "noesis-datos-cols:v4:";

/** Default visible columns when storage is empty / stale. */
const CLIENTES_DEFAULT_VISIBLE = [
  "name",
  "customerCode",
  "email",
  "phoneNumber",
  "totalPoints",
  "totalVisits",
  "totalSpent",
  "city",
  "note",
  "lastVisit",
];

const PROVEEDORES_DEFAULT_VISIBLE = [
  "name",
  "contact",
  "email",
  "phoneNumber",
  "website",
  "city",
  "countryCode",
  "note",
];

const DESCUENTOS_DEFAULT_VISIBLE = [
  "name",
  "type",
  "discountPercent",
  "discountAmount",
  "restrictedAccess",
  "stores",
];

const TURNOS_DEFAULT_VISIBLE = [
  "estado",
  "store",
  "openedBy",
  "openedAt",
  "closedAt",
  "startingCash",
  "netSales",
  "expectedCash",
  "actualCash",
  "descuadre",
  "pagos",
];

const RECIBOS_DEFAULT_VISIBLE = [
  "receiptNumber",
  "tipo",
  "store",
  "employee",
  "customer",
  "receiptDate",
  "totalMoney",
  "totalDiscount",
  "pagos",
];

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

/** One store → qty only; multiple → "Store: qty". */
function formatInventoryLevels(
  levels: Array<{ storeName?: unknown; storeExternalId?: unknown; inStock?: unknown }>,
): string {
  if (!levels.length) return "—";
  if (levels.length === 1) {
    const n = levels[0]?.inStock;
    return n == null || n === "" ? "—" : String(n);
  }
  return (
    levels
      .map((inv) => {
        const store = inv.storeName ?? inv.storeExternalId;
        const qty = inv.inStock == null || inv.inStock === "" ? "—" : String(inv.inStock);
        return `${store ?? "—"}: ${qty}`;
      })
      .join(" · ") || "—"
  );
}

function isDescriptionKey(key: string) {
  return key.toLowerCase() === "description" || key.toLowerCase() === "descripcion";
}

function isDateKey(key: string) {
  const k = key.toLowerCase();
  return (
    k.endsWith("at") ||
    k.endsWith("date") ||
    k === "firstvisit" ||
    k === "lastvisit" ||
    k === "openedat" ||
    k === "closedat"
  );
}

function formatCell(key: string, v: unknown): string {
  if (v == null) return "—";
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (typeof v === "object") {
    if (v instanceof Date && !Number.isNaN(v.getTime())) {
      return v.toLocaleString("es-VE", {
        dateStyle: "short",
        timeStyle: "short",
      });
    }
    try {
      return JSON.stringify(v);
    } catch {
      return String(v);
    }
  }
  if (key === "descuadre") {
    const n = typeof v === "number" ? v : Number(String(v));
    if (!Number.isFinite(n)) return "—";
    if (n === 0) return "0";
    const abs = Math.abs(n).toLocaleString("es", {
      minimumFractionDigits: 0,
      maximumFractionDigits: 4,
    });
    return n > 0 ? `+${abs}` : `−${abs}`;
  }
  if (
    key === "total" ||
    key === "costoAterrizaje" ||
    key === "totalMoney" ||
    key === "totalAmount" ||
    key === "monto" ||
    key === "capital" ||
    key === "salarioBase" ||
    key === "horasExtra" ||
    key === "comisiones" ||
    key === "bonos" ||
    key === "deducciones" ||
    key === "totalNeto"
  ) {
    const n = typeof v === "number" ? v : Number(String(v));
    if (Number.isFinite(n)) {
      return n.toLocaleString("es-VE", {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      });
    }
  }
  if (key === "cantidad" || key === "participacionPct") {
    const n = typeof v === "number" ? v : Number(String(v));
    if (Number.isFinite(n)) {
      const formatted = n.toLocaleString("es-VE", {
        minimumFractionDigits: 0,
        maximumFractionDigits: 4,
      });
      return key === "participacionPct" ? `${formatted}%` : formatted;
    }
  }
  const raw = String(v);
  if (isDescriptionKey(key)) return stripHtml(raw) || "—";
  if (isDateKey(key) && /^\d{4}-\d{2}-\d{2}T/.test(raw)) {
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) {
      return d.toLocaleString("es-VE", {
        dateStyle: "short",
        timeStyle: "short",
      });
    }
  }
  return raw;
}

/** Readable labels for the Nómina Fija / Gastos de Personal tables. */
function formatRowCell(
  resource: string,
  key: string,
  row: Record<string, unknown>,
): string {
  const v = row[key];
  if (
    resource === "nomina" &&
    (key === "fechaPago" || key === "periodoInicio" || key === "periodoFin")
  ) {
    if (v == null || v === "") return "—";
    const raw = v instanceof Date ? v.toISOString() : String(v);
    const m = raw.match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  if (
    (resource === "nomina_fija" || resource === "gastos_personal") &&
    typeof v === "string"
  ) {
    if (key === "frecuencia") {
      return v === "diario" ? "diaria" : v === "unico" ? "única" : v;
    }
    if (key === "categoria") return staffCategoryLabel(v);
  }
  return formatCell(key, v);
}

function compareValues(a: unknown, b: unknown): number {
  if (a == null && b == null) return 0;
  if (a == null) return 1;
  if (b == null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") {
    return Number(a) - Number(b);
  }
  const as =
    typeof a === "object" ? JSON.stringify(a) : String(a).toLowerCase();
  const bs =
    typeof b === "object" ? JSON.stringify(b) : String(b).toLowerCase();
  return as.localeCompare(bs, "es", { numeric: true, sensitivity: "base" });
}

function defaultVisibleCols(
  resource: ResourceId,
  all: string[],
  suffix?: string,
): string[] {
  if (resource === "gastos") {
    const order =
      suffix?.startsWith("recurrentes")
        ? GASTOS_REC_COL_ORDER
        : GASTOS_MOV_COL_ORDER;
    const preferred = order.filter((k) => all.includes(k));
    return preferred.length ? preferred : all;
  }
  if (resource === "nomina_fija" || resource === "gastos_personal") {
    return all.filter((k) => k !== "id" && k !== "updatedAt");
  }
  if (resource === "nomina") {
    const preferred = NOMINA_DEFAULT_VISIBLE.filter((k) => all.includes(k));
    return preferred.length ? preferred : all;
  }
  if (resource === "clientes") {
    const preferred = CLIENTES_DEFAULT_VISIBLE.filter((k) => all.includes(k));
    return preferred.length ? preferred : all;
  }
  if (resource === "proveedores") {
    const preferred = PROVEEDORES_DEFAULT_VISIBLE.filter((k) => all.includes(k));
    return preferred.length ? preferred : all;
  }
  if (resource === "descuentos") {
    const preferred = DESCUENTOS_DEFAULT_VISIBLE.filter((k) => all.includes(k));
    return preferred.length ? preferred : all;
  }
  if (resource === "turnos") {
    const preferred = TURNOS_DEFAULT_VISIBLE.filter((k) => all.includes(k));
    return preferred.length ? preferred : all;
  }
  if (resource === "recibos") {
    const preferred = RECIBOS_DEFAULT_VISIBLE.filter((k) => all.includes(k));
    return preferred.length ? preferred : all;
  }
  return all;
}

function colsStorageKey(resource: ResourceId, suffix?: string): string {
  return `${COLS_STORAGE_PREFIX}${resource}${suffix ? `:${suffix}` : ""}`;
}

function readVisibleCols(
  resource: ResourceId,
  all: string[],
  suffix?: string,
): string[] {
  const fallback = defaultVisibleCols(resource, all, suffix);
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(colsStorageKey(resource, suffix));
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return fallback;
    // Keep stored order, drop unknown keys for this table only.
    const allowed = parsed.filter(
      (k): k is string => typeof k === "string" && all.includes(k),
    );
    if (!allowed.length) return fallback;
    // Local-only Rol was added after some prefs were saved — surface it.
    if (
      resource === "empleados" &&
      all.includes("rol") &&
      !allowed.includes("rol")
    ) {
      const nameIdx = allowed.indexOf("name");
      allowed.splice(nameIdx >= 0 ? nameIdx + 1 : allowed.length, 0, "rol");
    }
    // Leaked prefs from the other Gastos view dropped these keys, or a
    // previous repair appended them after updatedAt. Restore default order.
    if (resource === "gastos") {
      const recurrentes = Boolean(suffix?.startsWith("recurrentes"));
      const must = recurrentes
        ? ["concepto", "monto", "frecuencia", "activo"]
        : ["fecha", "concepto", "monto", "estado"];
      if (must.some((key) => all.includes(key) && !allowed.includes(key))) {
        return fallback;
      }
      const updatedIdx = allowed.indexOf("updatedAt");
      const lateKey = recurrentes ? "frecuencia" : "fecha";
      const lateIdx = allowed.indexOf(lateKey);
      if (updatedIdx >= 0 && lateIdx > updatedIdx) return fallback;
    }
    return allowed;
  } catch {
    return fallback;
  }
}

function persistVisibleCols(
  resource: ResourceId,
  cols: string[],
  suffix?: string,
) {
  if (!cols.length) return;
  try {
    window.localStorage.setItem(
      colsStorageKey(resource, suffix),
      JSON.stringify(cols),
    );
  } catch {
    /* ignore */
  }
}

export default function DatosSettingsPage() {
  return (
    <Suspense
      fallback={
        <div className="flex flex-1 items-center justify-center p-8 text-sm text-[var(--muted-foreground)]">
          Cargando datos…
        </div>
      }
    >
      <DatosSettingsView />
    </Suspense>
  );
}

function DatosSettingsView() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [resource, setResource] = useState<ResourceId>(() =>
    resourceFromSearch(searchParams),
  );
  const [query, setQuery] = useState("");
  const [filters, setFilters] = useState<DatosFilters>(EMPTY_DATOS_FILTERS);
  const [filterDraft, setFilterDraft] =
    useState<DatosFilters>(EMPTY_DATOS_FILTERS);
  const [filterOpen, setFilterOpen] = useState(false);
  const [rows, setRows] = useState<ProductRow[]>([]);
  const [writableResource, setWritableResource] = useState<string | null>(
    null,
  );
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});

  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<(typeof PAGE_SIZES)[number]>(25);
  const [visibleCols, setVisibleCols] = useState<string[]>([]);
  /** Resource whose rows currently back `allColumns` / column prefs. */
  const [rowsResource, setRowsResource] = useState<ResourceId | null>(null);
  /** Gastos sub-view whose rows currently back the table. */
  const [rowsGastosView, setRowsGastosView] = useState<
    "movimientos" | "recurrentes" | null
  >(null);
  /** Resource the in-memory `visibleCols` were hydrated for (blocks cross-tab persist). */
  const colsOwnerRef = useRef<string | null>(null);
  const resourceRef = useRef(resource);
  resourceRef.current = resource;
  const [colsOpen, setColsOpen] = useState(false);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState<
    | "mirror"
    | "view"
    | "employee"
    | "expense"
    | "partner"
    | "payroll"
    | "payrollPlan"
    | "recurring"
  >("mirror");
  const [gastosView, setGastosView] = useState<"movimientos" | "recurrentes">(
    () =>
      resourceFromSearch(searchParams) === "gastos"
        ? gastosViewFromSearch(searchParams)
        : "movimientos",
  );
  /** Egresos Ver opens the same drawer with fields locked. */
  const [drawerReadOnly, setDrawerReadOnly] = useState(false);
  const gastosViewRef = useRef(gastosView);
  gastosViewRef.current = gastosView;
  const [editingRow, setEditingRow] = useState<Record<string, unknown> | null>(
    null,
  );
  const [saving, setSaving] = useState(false);
  const [deleteRow, setDeleteRow] = useState<Record<string, unknown> | null>(
    null,
  );
  const [totalOwnershipPercent, setTotalOwnershipPercent] = useState(0);
  const [canExtract, setCanExtract] = useState(false);
  const [extractOpen, setExtractOpen] = useState(false);

  useEffect(() => {
    const next = searchForResource(resource);
    const tab = searchParams.get("tab");
    const sub = searchParams.get("sub");
    const view = searchParams.get("view");
    const subMatches = next.sub ? sub === next.sub : !sub;
    const nextView =
      resource === "gastos"
        ? gastosView
        : (nominaSubFor(resource)?.id ?? null);
    const viewMatches = nextView ? view === nextView : !view;
    if (tab === next.tab && subMatches && viewMatches) return;
    const params = new URLSearchParams(searchParams.toString());
    params.set("tab", next.tab);
    if (next.sub) params.set("sub", next.sub);
    else params.delete("sub");
    if (nextView) params.set("view", nextView);
    else params.delete("view");
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [resource, gastosView, pathname, router, searchParams]);

  const load = useCallback(async () => {
    const requested = resource;
    setLoading(true);
    const params = new URLSearchParams({
      resource: requested,
      // High enough for historical receipt/shift mirrors after sync:history.
      limit: "20000",
    });
    if (filters.showDeleted) params.set("includeDeleted", "1");
    if (requested === "gastos" && gastosView === "recurrentes") {
      params.set("view", "recurrentes");
    }
    // Server-side date window (defaults match filter drawer first load).
    if (requested === "turnos" || requested === "recibos") {
      const range =
        filters.dateFrom || filters.dateTo
          ? { dateFrom: filters.dateFrom, dateTo: filters.dateTo }
          : lastMonthDateRange();
      if (range.dateFrom) params.set("dateFrom", range.dateFrom);
      if (range.dateTo) params.set("dateTo", range.dateTo);
    } else if (requested === "gastos" && gastosView === "movimientos") {
      const range =
        filters.dateFrom || filters.dateTo
          ? { dateFrom: filters.dateFrom, dateTo: filters.dateTo }
          : currentMonthFullDateRange();
      if (range.dateFrom) params.set("dateFrom", range.dateFrom);
      if (range.dateTo) params.set("dateTo", range.dateTo);
    } else if (
      requested === "ordenes_compra" ||
      requested === "ajustes_stock" ||
      requested === "recuentos" ||
      requested === "ponche_horas" ||
      requested === "nomina"
    ) {
      const range =
        filters.dateFrom || filters.dateTo
          ? { dateFrom: filters.dateFrom, dateTo: filters.dateTo }
          : currentMonthDateRange();
      if (range.dateFrom) params.set("dateFrom", range.dateFrom);
      if (range.dateTo) params.set("dateTo", range.dateTo);
    }
    const res = await fetch(`/api/settings/datos?${params}`);
    const data = (await res.json()) as {
      rows?: ProductRow[];
      editable?: boolean;
      writableResource?: string | null;
      totalOwnershipPercent?: number;
      canExtract?: boolean;
      error?: string;
    };
    // Ignore stale responses if the user switched tabs mid-flight.
    if (resourceRef.current !== requested) return;
    if (requested === "gastos" && gastosViewRef.current !== gastosView) return;
    if (!res.ok) {
      setError(data.error ?? "Error al cargar");
      setLoading(false);
      return;
    }
    setRows(data.rows ?? []);
    setRowsResource(requested);
    setRowsGastosView(requested === "gastos" ? gastosView : null);
    setWritableResource(data.writableResource ?? null);
    setCanExtract(Boolean(data.canExtract));
    setTotalOwnershipPercent(
      requested === "socios" && Number.isFinite(data.totalOwnershipPercent)
        ? Number(data.totalOwnershipPercent)
        : 0,
    );
    setError(null);
    setLoading(false);
  }, [
    resource,
    filters.showDeleted,
    filters.dateFrom,
    filters.dateTo,
    gastosView,
  ]);

  useEffect(() => {
    void load();
  }, [load]);

  const allColumns = useMemo(() => {
    // Never derive columns from another tab's rows (prevents pref leaks).
    if (rowsResource !== resource || !rows.length) return [] as string[];
    if (resource === "gastos" && rowsGastosView !== gastosView) {
      return [] as string[];
    }
    const keys = new Set<string>();
    for (const row of rows.slice(0, 40)) {
      for (const k of Object.keys(row)) {
        if (!HIDDEN_KEYS.has(k)) keys.add(k);
      }
    }
    const list = Array.from(keys);
    const order =
      resource === "productos"
        ? PRODUCTOS_COL_ORDER
        : resource === "clientes"
          ? CLIENTES_COL_ORDER
          : resource === "proveedores"
            ? PROVEEDORES_COL_ORDER
            : resource === "descuentos"
              ? DESCUENTOS_COL_ORDER
              : resource === "turnos"
                ? TURNOS_COL_ORDER
                : resource === "recibos"
                  ? RECIBOS_COL_ORDER
                    : resource === "gastos"
                    ? gastosView === "recurrentes"
                      ? GASTOS_REC_COL_ORDER
                      : GASTOS_MOV_COL_ORDER
                    : resource === "nomina"
                      ? NOMINA_COL_ORDER
                      : null;
    if (!order) return list;
    const rank = new Map(order.map((k, i) => [k, i]));
    return list.sort((a, b) => {
      const ai = rank.get(a) ?? 1000;
      const bi = rank.get(b) ?? 1000;
      if (ai !== bi) return ai - bi;
      return a.localeCompare(b);
    });
  }, [rows, resource, rowsResource, rowsGastosView, gastosView]);

  useEffect(() => {
    setPage(1);
    setSortKey(null);
    setSortDir("asc");
    setColsOpen(false);
    setQuery("");
    const next = defaultDatosFiltersForResource(resource);
    setFilters(next);
    setFilterDraft(next);
    setFilterOpen(false);
    colsOwnerRef.current = null;
    setVisibleCols([]);
    setRows([]);
    setRowsResource(null);
    setRowsGastosView(null);
    setExpanded({});
    setGastosView(
      resource === "gastos"
        ? gastosViewFromSearch(searchParams)
        : "movimientos",
    );
    setDrawerReadOnly(false);
    // searchParams is read only when the table resource changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resource]);

  useEffect(() => {
    if (resource !== "gastos") return;
    colsOwnerRef.current = null;
    setVisibleCols([]);
    setPage(1);
    setQuery("");
    setRows([]);
    setRowsResource(null);
    setRowsGastosView(null);
  }, [gastosView, resource]);

  // Hydrate column visibility from per-resource localStorage once rows match tab.
  useEffect(() => {
    if (rowsResource !== resource) return;
    if (resource === "gastos" && rowsGastosView !== gastosView) return;
    if (!allColumns.length) return;
    const owner =
      resource === "gastos" ? `${resource}:${gastosView}` : resource;
    const suffix =
      resource === "gastos"
        ? `${gastosView}:ord`
        : resource === "nomina"
          ? "pagos"
          : undefined;
    if (colsOwnerRef.current === owner) {
      // Same tab already hydrated — prune keys that vanished; don't clobber prefs.
      setVisibleCols((prev) => {
        const kept = prev.filter((c) => allColumns.includes(c));
        return kept.length
          ? kept
          : readVisibleCols(resource, allColumns, suffix);
      });
      return;
    }
    const next = readVisibleCols(resource, allColumns, suffix);
    colsOwnerRef.current = owner;
    setVisibleCols(next);
  }, [resource, rowsResource, rowsGastosView, allColumns, gastosView]);

  // Persist only when in-memory prefs belong to the active table.
  useEffect(() => {
    const owner =
      resource === "gastos" ? `${resource}:${gastosView}` : resource;
    const suffix =
      resource === "gastos"
        ? `${gastosView}:ord`
        : resource === "nomina"
          ? "pagos"
          : undefined;
    if (colsOwnerRef.current !== owner) return;
    if (rowsResource !== resource) return;
    if (resource === "gastos" && rowsGastosView !== gastosView) return;
    if (!allColumns.length || !visibleCols.length) return;
    // Only store keys that exist on this table.
    const scoped = visibleCols.filter((c) => allColumns.includes(c));
    if (!scoped.length) return;
    persistVisibleCols(resource, scoped, suffix);
  }, [resource, rowsResource, rowsGastosView, visibleCols, allColumns, gastosView]);

  const displayColumns = useMemo(() => {
    if (!visibleCols.length) return allColumns;
    return visibleCols.filter((c) => allColumns.includes(c));
  }, [visibleCols, allColumns]);

  const activeFilterCount = countActiveDatosFilters(filters, resource, {
    gastosView,
  });

  const productosFilterOptions = useMemo(
    () =>
      resource === "productos"
        ? collectProductosFilterOptions(rows as Record<string, unknown>[])
        : resource === "descuentos"
          ? collectDescuentosFilterOptions(rows as Record<string, unknown>[])
          : resource === "turnos"
            ? collectTurnosFilterOptions(rows as Record<string, unknown>[])
            : resource === "recibos"
              ? collectRecibosFilterOptions(rows as Record<string, unknown>[])
              : resource === "ordenes_compra" ||
                  resource === "ajustes_stock" ||
                  resource === "recuentos" ||
                  resource === "ponche_horas" ||
                  nominaSubFor(resource)
                ? collectBoFilterOptions(rows as Record<string, unknown>[])
                : { categories: [], stores: [] },
    [resource, rows],
  );

  const filteredSorted = useMemo(() => {
    let list = applyDatosFilters(rows, filters, resource) as ProductRow[];
    const needle = query.trim().toLowerCase();
    if (needle) {
      list = list.filter((row) =>
        displayColumns.some((c) =>
          formatRowCell(resource, c, row).toLowerCase().includes(needle),
        ),
      );
    }
    if (sortKey) {
      const key = sortKey;
      list = [...list].sort((a, b) => {
        const cmp = compareValues(a[key], b[key]);
        return sortDir === "asc" ? cmp : -cmp;
      });
    }
    return list;
  }, [rows, query, filters, resource, displayColumns, sortKey, sortDir]);

  const total = filteredSorted.length;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, pageCount);
  const pageRows = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredSorted.slice(start, start + pageSize);
  }, [filteredSorted, safePage, pageSize]);

  const rangeStart = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const rangeEnd = Math.min(safePage * pageSize, total);

  const isBoResource =
    resource === "ordenes_compra" ||
    resource === "ajustes_stock" ||
    resource === "recuentos" ||
    resource === "ponche_horas";
  const isExpenseResource = resource === "gastos";
  const showExtract =
    isExpenseResource && gastosView === "movimientos" && canExtract;
  const isArticulosResource = isArticulosSub(resource);
  const isInventarioResource = isInventarioSub(resource);
  const isTiendasResource = isTiendasSub(resource);
  const nominaSub = nominaSubFor(resource);
  const isPersonalResource = isPersonalSub(resource) || Boolean(nominaSub);
  const isInformesResource = isInformesSub(resource);
  const isPartnerResource = resource === "socios";
  const isPayrollResource = resource === "nomina";
  const payrollPlanKind =
    resource === "nomina_fija" || resource === "gastos_personal"
      ? resource
      : null;
  const isEmployeeResource = resource === "empleados";
  const canEditRow = Boolean(
    writableResource ||
      writableForResource(resource) ||
      isBoResource ||
      isExpenseResource ||
      isPartnerResource ||
      isPayrollResource ||
      isEmployeeResource,
  );
  const otherOwnershipPercent = useMemo(() => {
    if (!isPartnerResource || !editingRow) return totalOwnershipPercent;
    if (editingRow.__isNew || !editingRow.id) return totalOwnershipPercent;
    const own = Number(editingRow.participacionPct ?? 0);
    const ownN = Number.isFinite(own) ? own : 0;
    return Math.max(0, totalOwnershipPercent - ownN);
  }, [isPartnerResource, editingRow, totalOwnershipPercent]);
  const canCreate = canCreateForResource(resource);
  const originLabel = dataOriginLabel(resource);
  const canViewRow =
    resource === "turnos" ||
    resource === "recibos" ||
    isBoResource ||
    isEmployeeResource ||
    isExpenseResource ||
    Boolean(nominaSub);

  function toggleSort(col: string) {
    if (sortKey !== col) {
      setSortKey(col);
      setSortDir("asc");
      return;
    }
    setSortDir((d) => (d === "asc" ? "desc" : "asc"));
  }

  function toggleColumn(col: string) {
    const owner =
      resource === "gastos" ? `${resource}:${gastosView}` : resource;
    if (colsOwnerRef.current !== owner) return;
    setVisibleCols((prev) => {
      const base = prev.length ? prev : allColumns;
      if (base.includes(col)) {
        if (base.length <= 1) return base;
        return base.filter((c) => c !== col);
      }
      // Keep table column order when adding.
      const next = new Set([...base, col]);
      return allColumns.filter((c) => next.has(c));
    });
  }

  function closeDrawer() {
    setDrawerOpen(false);
    setEditingRow(null);
    setDrawerReadOnly(false);
  }

  useEffect(() => {
    const next = resourceFromSearch(searchParams);
    const nextView = gastosViewFromSearch(searchParams);
    if (next === "gastos" && nextView !== gastosViewRef.current) {
      setGastosView(nextView);
    }
    if (next === resourceRef.current) return;
    setResource(next);
    setExpanded({});
    closeDrawer();
    setMessage(null);
    // searchParams is the navigation source; closeDrawer is stable enough for this page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  function openFilterDrawer() {
    setFilterDraft(filters);
    setColsOpen(false);
    closeDrawer();
    setFilterOpen(true);
  }

  function closeFilterDrawer() {
    setFilterOpen(false);
  }

  function applyFilterDrawer() {
    setFilters(filterDraft);
    setPage(1);
    setFilterOpen(false);
  }

  function onExpensesImported(result: ImportResult) {
    setExtractOpen(false);
    setError(null);
    const current =
      filters.dateFrom || filters.dateTo
        ? { dateFrom: filters.dateFrom, dateTo: filters.dateTo }
        : currentMonthFullDateRange();
    // Widen the list so expenses imported from other months are visible.
    const dateFrom =
      result.from && current.dateFrom && result.from < current.dateFrom
        ? result.from
        : current.dateFrom;
    const dateTo =
      result.to && current.dateTo && result.to > current.dateTo
        ? result.to
        : current.dateTo;
    if (dateFrom !== current.dateFrom || dateTo !== current.dateTo) {
      const next = { ...filters, dateFrom, dateTo };
      setFilters(next);
      setFilterDraft(next);
      setPage(1);
      setMessage(
        `${importMessage(result)} Se amplió el filtro de fechas para mostrarlos.`,
      );
      return;
    }
    setMessage(importMessage(result));
    void load();
  }

  function clearFilterDrawer() {
    const next = defaultDatosFiltersForResource(resource);
    setFilterDraft(next);
    setFilters(next);
    setPage(1);
    setFilterOpen(false);
  }

  function openCreate() {
    if (!canCreate) return;
    setDrawerReadOnly(false);
    setMessage(null);
    setError(null);
    setColsOpen(false);
    setFilterOpen(false);
    if (isExpenseResource) {
      if (gastosView === "recurrentes") {
        setDrawerMode("recurring");
        setEditingRow({
          __isNew: true,
          categoria: "general",
          concepto: "",
          metodoPago: "efectivo",
          frecuencia: "mensual",
          intervalo: 1,
          fechaInicio: ymdCaracas(),
          activo: true,
          monto: "",
        });
        setDrawerOpen(true);
        return;
      }
      setDrawerMode("expense");
      setEditingRow({
        __isNew: true,
        // Business calendar day (America/Caracas) — matches Gastos date filters.
        fecha: ymdCaracas(),
        categoria: "general",
        concepto: "",
        metodoPago: "efectivo",
        estado: "pagado",
        monto: "",
      });
      setDrawerOpen(true);
      return;
    }
    if (isPartnerResource) {
      setDrawerMode("partner");
      setEditingRow({
        __isNew: true,
        nombreCompleto: "",
        telefono: "",
        email: "",
        participacionPct: "",
        capital: "",
        fechaIngreso: ymdCaracas(),
        estado: "activo",
        notas: "",
      });
      setDrawerOpen(true);
      return;
    }
    if (payrollPlanKind) {
      setDrawerMode("payrollPlan");
      setEditingRow({ __isNew: true });
      setDrawerOpen(true);
      return;
    }
    if (isPayrollResource) {
      setDrawerMode("payroll");
      setEditingRow({
        __isNew: true,
        employeeExternalId: "",
        empleado: "",
        periodoInicio: ymdCaracas(),
        periodoFin: ymdCaracas(),
        salarioBase: "",
        horasExtra: "",
        comisiones: "",
        bonos: "",
        deducciones: "",
        metodoPago: "transferencia",
        fechaPago: "",
        estado: "pendiente",
        notas: "",
      });
      setDrawerOpen(true);
      return;
    }
    setDrawerMode("mirror");
    if (isBoResource) {
      const blank =
        resource === "ordenes_compra"
          ? {
              __isNew: true,
              numero: "",
              estado: "OPEN",
              tienda: "",
              proveedor: "",
              nota: "",
              total: null,
              lines: [],
            }
          : resource === "ajustes_stock"
            ? {
                __isNew: true,
                numero: "",
                tienda: "",
                motivo: "",
                empleado: "",
                nota: "",
                total: null,
                lines: [],
              }
            : {
                __isNew: true,
                numero: "",
                estado: "IN_PROGRESS",
                tienda: "",
                empleado: "",
                nota: "",
                total: null,
                descuadre: 0,
                lines: [],
              };
      setEditingRow(blank);
    } else {
      setEditingRow({ __isNew: true, externalId: "" });
    }
    setDrawerOpen(true);
  }

  function openEdit(row: Record<string, unknown>) {
    setDrawerReadOnly(false);
    setMessage(null);
    setError(null);
    setColsOpen(false);
    setFilterOpen(false);
    if (resource === "turnos" || resource === "recibos") {
      setDrawerMode("view");
      setEditingRow(row);
      setDrawerOpen(true);
      return;
    }
    if (isEmployeeResource) {
      setDrawerMode("employee");
      setEditingRow(row);
      setDrawerOpen(true);
      return;
    }
    if (isExpenseResource) {
      if (gastosView === "recurrentes") {
        setDrawerMode("recurring");
        setEditingRow(row);
        setDrawerOpen(true);
        return;
      }
      setDrawerMode("expense");
      setEditingRow(row);
      setDrawerOpen(true);
      return;
    }
    if (isPartnerResource) {
      setDrawerMode("partner");
      setEditingRow(row);
      setDrawerOpen(true);
      return;
    }
    if (payrollPlanKind) {
      setDrawerMode("payrollPlan");
      setEditingRow(row);
      setDrawerOpen(true);
      return;
    }
    if (isPayrollResource) {
      setDrawerMode("payroll");
      setEditingRow(row);
      setDrawerOpen(true);
      return;
    }
    if (isBoResource) {
      setDrawerMode("mirror");
      setEditingRow(row);
      setDrawerOpen(true);
      return;
    }
    const writable = writableResource ?? writableForResource(resource);
    if (!writable) return;
    setDrawerMode("mirror");
    setEditingRow(row);
    setDrawerOpen(true);
  }

  function openView(row: Record<string, unknown>) {
    openEdit(row);
    setDrawerReadOnly(true);
  }

  useEffect(() => {
    if (!drawerOpen && !colsOpen && !filterOpen && !deleteRow) return;
    function onKey(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (deleteRow) closeDeleteDialog();
      else if (filterOpen) closeFilterDrawer();
      else if (drawerOpen) closeDrawer();
      else setColsOpen(false);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawerOpen, colsOpen, filterOpen, deleteRow]);

  function openDeleteDialog(row: Record<string, unknown>) {
    setMessage(null);
    setError(null);
    setDeleteRow(row);
  }

  function closeDeleteDialog() {
    if (saving) return;
    setDeleteRow(null);
  }

  async function markProjectedPaid(row: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/settings/datos/gastos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: String(row.id ?? ""),
          materialize: true,
          esProyectado: true,
          recurrenteId: row.recurrenteId,
          occurrenceDate: row.occurrenceDate,
          expenseDate: row.occurrenceDate ?? row.fecha,
          category: row.categoria,
          concept: row.concepto,
          description: row.descripcion === "—" ? "" : row.descripcion,
          payee: row.proveedor === "—" ? "" : row.proveedor,
          paymentMethod: row.metodoPago,
          amount: row.monto,
          status: "pagado",
          notes: row.notas === "—" ? "" : row.notas,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "No se pudo registrar");
      setMessage("Gasto marcado como pagado (Solo Local). La plantilla no cambia.");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al registrar");
    } finally {
      setSaving(false);
    }
  }

  async function toggleRecurringActive(row: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    try {
      const next = !(row.activo !== false && row.active !== false);
      const res = await fetch("/api/settings/datos/gastos-recurrentes", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: String(row.id ?? ""), activo: next }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "No se pudo actualizar");
      setMessage(
        next
          ? "Plantilla activada (Solo Local)."
          : "Plantilla pausada (Solo Local). Deja de proyectar.",
      );
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al actualizar");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeleteLocal() {
    const writable = writableResource ?? writableForResource(resource);
    if (!writable || !deleteRow) return;
    setSaving(true);
    setError(null);
    try {
      if (writable === "gastos") {
        const id = String(deleteRow.id ?? "");
        if (!id) throw new Error("id requerido");
        if (deleteRow.esProyectado) {
          throw new Error("Un gasto programado no se elimina; pausa la plantilla.");
        }
        const res = await fetch(
          `/api/settings/datos/gastos?id=${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? "No se pudo eliminar");
        setMessage("Gasto oculto (soft-delete local). Loyverse no aplica.");
        setDeleteRow(null);
        await load();
        return;
      }
      if (writable === "gastos_recurrentes") {
        const id = String(deleteRow.id ?? "");
        if (!id) throw new Error("id requerido");
        const res = await fetch(
          `/api/settings/datos/gastos-recurrentes?id=${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? "No se pudo eliminar");
        setMessage(
          "Plantilla oculta (soft-delete local). Los pagos ya registrados se conservan.",
        );
        setDeleteRow(null);
        await load();
        return;
      }
      if (writable === "socios") {
        const id = String(deleteRow.id ?? "");
        if (!id) throw new Error("id requerido");
        const res = await fetch(
          `/api/settings/datos/socios?id=${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? "No se pudo eliminar");
        setMessage("Socio oculto (soft-delete local). Loyverse no aplica.");
        setDeleteRow(null);
        await load();
        return;
      }
      if (writable === "nomina_fija" || writable === "gastos_personal") {
        const id = String(deleteRow.id ?? "");
        if (!id) throw new Error("id requerido");
        const fixed = writable === "nomina_fija";
        const path = fixed ? "nomina-fija" : "gastos-personal";
        const res = await fetch(
          `/api/settings/datos/${path}?id=${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? "No se pudo eliminar");
        setMessage(
          fixed
            ? "Nómina fija oculta (soft-delete local). Loyverse no aplica."
            : "Gasto de personal oculto (soft-delete local). Loyverse no aplica.",
        );
        setDeleteRow(null);
        await load();
        return;
      }
      if (writable === "nomina") {
        const id = String(deleteRow.id ?? "");
        if (!id) throw new Error("id requerido");
        const res = await fetch(
          `/api/settings/datos/nomina?id=${encodeURIComponent(id)}`,
          { method: "DELETE" },
        );
        const data = (await res.json()) as { error?: string };
        if (!res.ok) throw new Error(data.error ?? "No se pudo eliminar");
        setMessage("Nómina oculta (soft-delete local). Loyverse no aplica.");
        setDeleteRow(null);
        await load();
        return;
      }
      const externalId = String(deleteRow.externalId ?? "");
      if (!externalId) return;
      const res = await fetch("/api/settings/datos/mirror", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ resource: writable, externalId }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "No se pudo eliminar local");
      setMessage(
        writable === "purchase_orders" ||
          writable === "stock_adjustments" ||
          writable === "inventory_counts"
          ? "Documento eliminado solo en Postgres (local). Loyverse no cambia."
          : "Eliminado solo en Postgres (soft-delete local).",
      );
      setDeleteRow(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al eliminar");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDeleteLoyverse() {
    const writable = writableResource ?? writableForResource(resource);
    if (!writable || !deleteRow) return;
    // Local-only / BO docs: never delete in Loyverse from Datos.
    if (
      writable === "purchase_orders" ||
      writable === "stock_adjustments" ||
      writable === "inventory_counts" ||
      writable === "employees" ||
      writable === "gastos" ||
      writable === "gastos_recurrentes" ||
      writable === "socios" ||
      writable === "nomina" ||
      writable === "nomina_fija" ||
      writable === "gastos_personal"
    ) {
      setError(
        "Este recurso no se elimina en Loyverse desde Datos (solo local).",
      );
      return;
    }
    const externalId = String(deleteRow.externalId ?? "");
    if (!externalId) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/integrations/loyverse/write", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "delete",
          resource: writable,
          externalId,
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) throw new Error(data.error ?? "Delete en Loyverse falló");
      setMessage("Eliminación enviada a Loyverse (POS) y mirror actualizado.");
      setDeleteRow(null);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Error al eliminar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="relative flex w-full flex-1 flex-col">
      <header className={SETTINGS_PAGE_HEADER}>
        <h1 className="font-[family-name:var(--font-display)] text-2xl">
          Gestión de datos
        </h1>
        <p className={`${SETTINGS_SUBTITLE} max-w-2xl`}>
          Revisa y organiza la información de tu negocio. Los cambios en
          Loyverse se hacen solo con la API oficial.
        </p>
        <SettingsTabStrip
          aria-label="Recursos de datos"
          items={TOP_TABS}
          value={topTabForResource(resource)}
          onChange={(id) => {
            if (id === "articulos") {
              if (!isArticulosSub(resource)) setResource("productos");
            } else if (id === "inventario") {
              if (!isInventarioSub(resource)) setResource("ordenes_compra");
            } else if (id === "tiendas") {
              if (!isTiendasSub(resource)) setResource("tiendas");
            } else if (id === "personal") {
              if (!isPersonalResource) setResource("empleados");
            } else if (id === "informes") {
              if (!isInformesSub(resource)) setResource("turnos");
            } else if (isResourceId(id)) {
              setResource(id);
            }
            setExpanded({});
            closeDrawer();
            setMessage(null);
          }}
        />
        {isArticulosResource ? (
          <DatosSubnav
            aria-label="Vistas de Artículos"
            items={ARTICULOS_SUBS}
            value={resource}
            onChange={(id) => {
              if (!isArticulosSub(id) || id === resource) return;
              setResource(id);
              setExpanded({});
              closeDrawer();
              setMessage(null);
            }}
          />
        ) : null}
        {isInventarioResource ? (
          <DatosSubnav
            aria-label="Vistas de Administración de inventario"
            items={INVENTARIO_SUBS}
            value={resource}
            onChange={(id) => {
              if (!isInventarioSub(id) || id === resource) return;
              setResource(id);
              setExpanded({});
              closeDrawer();
              setMessage(null);
            }}
          />
        ) : null}
        {isTiendasResource ? (
          <DatosSubnav
            aria-label="Vistas de Tiendas"
            items={TIENDAS_SUBS}
            value={resource}
            onChange={(id) => {
              if (!isTiendasSub(id) || id === resource) return;
              setResource(id);
              setExpanded({});
              closeDrawer();
              setMessage(null);
            }}
          />
        ) : null}
        {isPersonalResource ? (
          <DatosSubnav
            aria-label="Vistas de Personal"
            items={PERSONAL_SUBS}
            value={nominaSub ? "nomina" : resource}
            onChange={(id) => {
              if (!isPersonalSub(id) || id === resource) return;
              if (id === "nomina" && nominaSub) return;
              setResource(id);
              setExpanded({});
              closeDrawer();
              setMessage(null);
            }}
          />
        ) : null}
        {isInformesResource ? (
          <DatosSubnav
            aria-label="Vistas de Informes"
            items={INFORMES_SUBS}
            value={resource}
            onChange={(id) => {
              if (!isInformesSub(id) || id === resource) return;
              setResource(id);
              setExpanded({});
              closeDrawer();
              setMessage(null);
            }}
          />
        ) : null}
        {nominaSub ? (
          <DatosSubnav
            aria-label="Vistas de Nómina"
            items={NOMINA_SUBS}
            value={nominaSub.id}
            compact
            onChange={(id) => {
              const target = NOMINA_SUBS.find((s) => s.id === id);
              if (!target || target.resource === resource) return;
              setResource(target.resource);
              setExpanded({});
              closeDrawer();
              setMessage(null);
            }}
          />
        ) : null}
        {isExpenseResource ? (
          <DatosSubnav
            aria-label="Vistas de Egresos"
            items={EGRESOS_SUBS}
            value={gastosView}
            compact
            scroll
            onChange={(id) => {
              if (id === "movimientos" || id === "recurrentes") {
                setGastosView(id);
              }
            }}
          />
        ) : null}
      </header>

      <div className={`${SETTINGS_CONTENT_TOP} flex flex-wrap items-center gap-2`}>
        <label className="relative min-w-[8rem] flex-1 basis-[10rem]">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[var(--muted-foreground)]"
            aria-hidden
          />
          <input
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(1);
            }}
            placeholder="Buscar…"
            className="h-10 w-full rounded-md border border-[var(--border)] bg-transparent py-2 pl-9 pr-3 text-sm"
            aria-label="Buscar en la tabla"
          />
        </label>
        <div className="flex max-w-full shrink-0 flex-wrap items-center gap-1.5 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn(
              "h-10 px-2.5 sm:px-3",
              filters.showDeleted &&
                "border-amber-500/60 bg-amber-50 text-amber-950 dark:bg-amber-950/30 dark:text-amber-100",
            )}
            aria-label={
              activeFilterCount > 0
                ? `Filtros (${activeFilterCount} activos)`
                : "Filtros"
            }
            aria-expanded={filterOpen}
            aria-haspopup="dialog"
            onClick={openFilterDrawer}
          >
            <ListFilter className="size-4" aria-hidden />
            <span className="hidden min-[400px]:inline" aria-hidden>
              Filtros
            </span>
            {activeFilterCount > 0 ? (
              <span className="inline-flex min-w-5 items-center justify-center rounded-md bg-[var(--foreground)] px-1.5 text-[10px] font-medium text-[var(--background)] min-[400px]:ml-1">
                {activeFilterCount}
              </span>
            ) : null}
          </Button>
          <div className="relative">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10 px-2.5 sm:px-3"
              aria-label="Columnas"
              aria-expanded={colsOpen}
              onClick={() => setColsOpen((v) => !v)}
            >
              <Columns3 className="size-4" aria-hidden />
              <span className="hidden min-[400px]:inline" aria-hidden>
                Columnas
              </span>
            </Button>
            {colsOpen ? (
              <div className="absolute right-0 z-30 mt-1 max-h-64 w-56 overflow-y-auto rounded-md border border-[var(--border)] bg-[var(--background)] p-2 shadow-lg">
                <p className="px-1 pb-1 text-xs text-[var(--muted-foreground)]">
                  Mostrar u ocultar (se guarda por pestaña)
                </p>
                {allColumns.map((c) => (
                  <label
                    key={c}
                    className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 text-sm hover:bg-[var(--muted)]/50"
                  >
                    <input
                      type="checkbox"
                      checked={displayColumns.includes(c)}
                      onChange={() => toggleColumn(c)}
                    />
                    <span className="truncate font-mono text-xs">{c}</span>
                  </label>
                ))}
              </div>
            ) : null}
          </div>
          {showExtract ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-10 gap-1.5 px-2.5 sm:gap-2 sm:px-3"
              aria-haspopup="dialog"
              onClick={() => {
                setColsOpen(false);
                setMessage(null);
                setExtractOpen(true);
              }}
            >
              <ListPlus className="hidden size-4 sm:block" aria-hidden />
              Extraer gastos
            </Button>
          ) : null}
          {canCreate ? (
            <Button
              type="button"
              size="sm"
              className="h-10"
              onClick={openCreate}
            >
              Nuevo
            </Button>
          ) : null}
        </div>
      </div>

      {message ? (
        <p className="mt-3 rounded-md border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm text-emerald-900 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-100">
          {message}
        </p>
      ) : null}
      {error ? <p className="mt-3 text-sm text-red-700">{error}</p> : null}

      <div className="relative mt-4 min-h-0 flex-1 overflow-hidden rounded-lg border border-[var(--border)]">
        <div className="max-h-[min(70vh,42rem)] overflow-x-auto overflow-y-auto overscroll-contain">
          {loading ? (
            <p className="p-4 text-sm text-[var(--muted-foreground)]">
              Cargando…
            </p>
          ) : pageRows.length === 0 ? (
            <p className="p-4 text-sm text-[var(--muted-foreground)]">
              Sin filas. Ajusta la búsqueda o los filtros.
            </p>
          ) : (
            <table className="min-w-full text-left text-sm">
              <thead className="border-b border-[var(--border)] bg-[color-mix(in_srgb,var(--background)_92%,var(--muted))] text-xs uppercase tracking-wide text-[var(--muted-foreground)]">
                <tr>
                  {resource === "productos" ? (
                    <th className="w-8 px-2 py-2" aria-label="Expandir" />
                  ) : null}
                  {displayColumns.map((c) => {
                    const active = sortKey === c;
                    return (
                      <th key={c} className="whitespace-nowrap px-2 py-2 font-medium">
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 rounded px-1 py-0.5 hover:bg-[var(--muted)]/70 hover:text-[var(--foreground)]"
                          onClick={() => toggleSort(c)}
                        >
                          {c}
                          {active ? (
                            sortDir === "asc" ? (
                              <ArrowUp className="size-3.5" aria-hidden />
                            ) : (
                              <ArrowDown className="size-3.5" aria-hidden />
                            )
                          ) : (
                            <ArrowUpDown className="size-3.5 opacity-40" aria-hidden />
                          )}
                        </button>
                      </th>
                    );
                  })}
                  {canEditRow || writableResource || canViewRow ? (
                    <th className="px-3 py-2 font-medium">
                      <span className="sr-only">Acciones</span>
                    </th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border)]">
                {pageRows.map((row, i) => {
                  const key = String(row.id ?? i);
                  const open = Boolean(expanded[key]);
                  return (
                    <FragmentRow
                      key={key}
                      row={row}
                      columns={displayColumns}
                      resource={resource}
                      open={open}
                      canEdit={canEditRow}
                      canView={canViewRow}
                      writableResource={writableResource}
                      saving={saving}
                      onToggle={() =>
                        setExpanded((prev) => ({ ...prev, [key]: !open }))
                      }
                      onEdit={() => openEdit(row)}
                      onView={
                        resource === "gastos" || nominaSub
                          ? () => openView(row)
                          : undefined
                      }
                      onDeleteMirror={() => openDeleteDialog(row)}
                      onMarkPaid={
                        row.esProyectado
                          ? () => void markProjectedPaid(row)
                          : undefined
                      }
                      onToggleActive={
                        gastosView === "recurrentes" && resource === "gastos"
                          ? () => void toggleRecurringActive(row)
                          : undefined
                      }
                    />
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      </div>

      <div className="mt-3 mb-4 flex flex-col gap-2 text-sm sm:flex-row sm:flex-wrap sm:items-center sm:justify-between sm:gap-3">
        <div className="shrink-0 space-y-0.5">
          <p className="text-[var(--muted-foreground)]">
            {total === 0
              ? "0 registros"
              : `Mostrando ${rangeStart}–${rangeEnd} de ${total}`}
          </p>
          <p className="text-[11px] text-[var(--muted-foreground)]/80">
            Origen: {originLabel}
            {isPartnerResource
              ? ` · Participación asignada: ${totalOwnershipPercent.toLocaleString("es-VE", { maximumFractionDigits: 2 })}%`
              : ""}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
          <label className="mr-auto flex items-center gap-1.5 text-xs text-[var(--muted-foreground)] sm:mr-0 sm:gap-2">
            <span className="max-[380px]:sr-only">Por página</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value) as (typeof PAGE_SIZES)[number]);
                setPage(1);
              }}
              aria-label="Por página"
              className="h-8 rounded-md border border-[var(--border)] bg-[var(--background)] px-2 text-sm text-[var(--foreground)]"
            >
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-w-8 px-2 sm:min-w-0 sm:px-3"
            disabled={safePage <= 1}
            aria-label="Primera"
            onClick={() => setPage(1)}
          >
            <ChevronsLeft className="size-4 sm:hidden" aria-hidden />
            <span className="hidden sm:inline">Primera</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-w-8 px-2 sm:min-w-0 sm:px-3"
            disabled={safePage <= 1}
            aria-label="Anterior"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
          >
            <ChevronLeft className="size-4 sm:hidden" aria-hidden />
            <span className="hidden sm:inline">Anterior</span>
          </Button>
          <span className="min-w-[3.25rem] text-center text-xs text-[var(--muted-foreground)] tabular-nums sm:min-w-0">
            <span className="hidden sm:inline">Página </span>
            {safePage} / {pageCount}
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-w-8 px-2 sm:min-w-0 sm:px-3"
            disabled={safePage >= pageCount}
            aria-label="Siguiente"
            onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
          >
            <ChevronRight className="size-4 sm:hidden" aria-hidden />
            <span className="hidden sm:inline">Siguiente</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="min-w-8 px-2 sm:min-w-0 sm:px-3"
            disabled={safePage >= pageCount}
            aria-label="Última"
            onClick={() => setPage(pageCount)}
          >
            <ChevronsRight className="size-4 sm:hidden" aria-hidden />
            <span className="hidden sm:inline">Última</span>
          </Button>
        </div>
      </div>

      <DatosFilterDrawer
        open={filterOpen}
        resource={resource}
        resourceLabel={
          RESOURCES.find((r) => r.id === resource)?.label ?? resource
        }
        draft={filterDraft}
        onDraftChange={setFilterDraft}
        onApply={applyFilterDrawer}
        onClear={clearFilterDrawer}
        onClose={closeFilterDrawer}
        gastosView={resource === "gastos" ? gastosView : undefined}
        filterOptions={
          resource === "productos" ||
          resource === "descuentos" ||
          resource === "turnos" ||
          resource === "recibos" ||
          resource === "ordenes_compra" ||
          resource === "ajustes_stock" ||
          resource === "recuentos" ||
          resource === "ponche_horas" ||
          nominaSub
            ? productosFilterOptions
            : undefined
        }
      />

      {drawerOpen &&
      drawerMode === "mirror" &&
      editingRow &&
      isBoResource ? (
        <DatosBoDrawer
          open
          row={editingRow}
          kind={
            (writableResource as
              | "purchase_orders"
              | "stock_adjustments"
              | "inventory_counts"
              | "timecards"
              | null) ??
            (resource === "ordenes_compra"
              ? "purchase_orders"
              : resource === "ajustes_stock"
                ? "stock_adjustments"
                : resource === "recuentos"
                  ? "inventory_counts"
                  : "timecards")
          }
          onClose={closeDrawer}
          onSaved={() => {
            setMessage(
              resource === "ordenes_compra" ||
                resource === "ajustes_stock" ||
                resource === "recuentos"
                ? "Documento actualizado solo en Postgres (local)."
                : "Actualizado desde Back Office",
            );
            setError(null);
            void load();
          }}
        />
      ) : null}

      {drawerOpen &&
      drawerMode === "mirror" &&
      editingRow &&
      !isBoResource &&
      !isEmployeeResource &&
      !isExpenseResource &&
      !isPartnerResource &&
      !isPayrollResource &&
      !payrollPlanKind &&
      (writableResource ?? writableForResource(resource)) ? (
        <DatosEditDrawer
          open
          writable={
            (writableResource ?? writableForResource(resource)) as string
          }
          resourceLabel={
            RESOURCES.find((r) => r.id === resource)?.label ?? resource
          }
          row={editingRow}
          onClose={closeDrawer}
          onSaved={(msg) => {
            setMessage(msg);
            setError(null);
            void load();
          }}
          onError={(msg) => setError(msg)}
        />
      ) : null}

      {drawerOpen && drawerMode === "employee" && editingRow ? (
        <DatosEmployeeDrawer
          open
          row={editingRow}
          onClose={closeDrawer}
          onSaved={(msg) => {
            setMessage(msg);
            setError(null);
            void load();
          }}
          onError={(msg) => setError(msg)}
        />
      ) : null}

      {drawerOpen && drawerMode === "recurring" && editingRow ? (
        <DatosRecurringDrawer
          open
          row={editingRow}
          readOnly={drawerReadOnly}
          onClose={closeDrawer}
          onSaved={(msg) => {
            setMessage(msg);
            setError(null);
            void load();
          }}
          onError={(msg) => setError(msg)}
        />
      ) : null}

      {extractOpen && showExtract ? (
        <DatosExtractExpenses
          initialFrom={filters.dateFrom || currentMonthFullDateRange().dateFrom}
          initialTo={filters.dateTo || currentMonthFullDateRange().dateTo}
          onClose={() => setExtractOpen(false)}
          onImported={onExpensesImported}
        />
      ) : null}

      {drawerOpen && drawerMode === "expense" && editingRow ? (
        <DatosExpenseDrawer
          open
          row={editingRow}
          readOnly={drawerReadOnly}
          onClose={closeDrawer}
          onSaved={(msg) => {
            setMessage(msg);
            setError(null);
            void load();
          }}
          onError={(msg) => setError(msg)}
        />
      ) : null}

      {drawerOpen && drawerMode === "partner" && editingRow ? (
        <DatosPartnerDrawer
          open
          row={editingRow}
          otherOwnershipPercent={otherOwnershipPercent}
          onClose={closeDrawer}
          onSaved={(msg) => {
            setMessage(msg);
            setError(null);
            void load();
          }}
          onError={(msg) => setError(msg)}
        />
      ) : null}

      {drawerOpen && drawerMode === "payroll" && editingRow ? (
        <DatosPayrollDrawer
          open
          row={editingRow}
          readOnly={drawerReadOnly}
          onClose={closeDrawer}
          onSaved={(msg) => {
            setMessage(msg);
            setError(null);
            void load();
          }}
          onError={(msg) => setError(msg)}
        />
      ) : null}

      {drawerOpen &&
      drawerMode === "payrollPlan" &&
      editingRow &&
      payrollPlanKind ? (
        <DatosPayrollPlanDrawer
          kind={payrollPlanKind}
          row={editingRow}
          readOnly={drawerReadOnly}
          onClose={closeDrawer}
          onSaved={(msg) => {
            setMessage(msg);
            setError(null);
            void load();
          }}
        />
      ) : null}

      {drawerOpen && drawerMode === "view" && editingRow ? (
        resource === "recibos" ? (
          <DatosReceiptDrawer open row={editingRow} onClose={closeDrawer} />
        ) : (
          <DatosShiftDrawer open row={editingRow} onClose={closeDrawer} />
        )
      ) : null}

      {deleteRow &&
      (writableResource ?? writableForResource(resource)) ? (
        <DatosDeleteDialog
          open
          resourceLabel={
            RESOURCES.find((r) => r.id === resource)?.label ?? resource
          }
          writable={
            (writableResource ?? writableForResource(resource)) as string
          }
          rowLabel={String(
            (resource === "gastos_personal" ? deleteRow.concepto : null) ??
            deleteRow.nombreCompleto ??
              deleteRow.empleado ??
              deleteRow.name ??
              deleteRow.concepto ??
              deleteRow.title ??
              deleteRow.externalId ??
              "registro",
          )}
          saving={saving}
          onClose={closeDeleteDialog}
          onConfirmLocal={() => void confirmDeleteLocal()}
          onConfirmLoyverse={() => void confirmDeleteLoyverse()}
        />
      ) : null}
    </div>
  );
}

function FragmentRow(props: {
  row: ProductRow;
  columns: string[];
  resource: ResourceId;
  open: boolean;
  canEdit: boolean;
  canView: boolean;
  writableResource: string | null;
  saving: boolean;
  onToggle: () => void;
  onEdit: () => void;
  onView?: () => void;
  onDeleteMirror: () => void;
  onMarkPaid?: () => void;
  onToggleActive?: () => void;
}) {
  const {
    row,
    columns,
    resource,
    open,
    canEdit,
    canView,
    writableResource,
    saving,
    onToggle,
    onEdit,
    onView,
    onDeleteMirror,
    onMarkPaid,
    onToggleActive,
  } = props;
  const isProjected = Boolean(row.esProyectado);
  const variants = Array.isArray(row.variants) ? row.variants : [];
  const hasRealVariants = Boolean(row.hasRealVariants) && variants.length > 0;
  const showActions = canEdit || canView || Boolean(writableResource);
  const isDeleted = Boolean(row.deletedAt);

  return (
    <>
      <tr
        className={cn(
          "align-top hover:bg-[var(--muted)]/20",
          isDeleted &&
            "bg-amber-50/80 text-[var(--muted-foreground)] line-through decoration-amber-700/40 dark:bg-amber-950/25",
        )}
        data-deleted={isDeleted ? "1" : undefined}
      >
        {resource === "productos" ? (
          <td className="px-2 py-2">
            {hasRealVariants ? (
              <button
                type="button"
                className="inline-flex size-7 items-center justify-center rounded-md text-[var(--muted-foreground)] hover:bg-[var(--muted)]"
                aria-expanded={open}
                aria-label={open ? "Ocultar variantes" : "Ver variantes"}
                onClick={onToggle}
              >
                {open ? (
                  <ChevronDown className="size-4" />
                ) : (
                  <ChevronRight className="size-4" />
                )}
              </button>
            ) : (
              <span className="inline-block size-7" aria-hidden />
            )}
          </td>
        ) : null}
        {columns.map((c, colIndex) => {
          // Recuentos «descuadre»: plain quantity (mismatched lines); badges only in drawer.
          const text =
            resource === "recuentos" && c === "descuadre"
              ? (() => {
                  const n =
                    typeof row.descuadre === "number"
                      ? row.descuadre
                      : Number(row.descuadre);
                  if (!Number.isFinite(n)) return "—";
                  return String(n);
                })()
              : formatRowCell(resource, c, row);
          const showDeletedBadge =
            isDeleted && (c === "name" || colIndex === 0);
          const showProjectedBadge =
            isProjected && (c === "concepto" || colIndex === 0);
          return (
            <td
              key={c}
              className={cn(
                "max-w-[14rem] truncate px-3 py-2",
                isDeleted && "no-underline",
              )}
              title={text}
            >
              {showDeletedBadge ? (
                <span className="mr-1.5 inline-flex shrink-0 items-center rounded border border-amber-600/40 bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-amber-950 no-underline dark:border-amber-500/40 dark:bg-amber-900/50 dark:text-amber-50">
                  Eliminado
                </span>
              ) : null}
              {showProjectedBadge ? (
                <span className="mr-1.5 inline-flex shrink-0 items-center rounded border border-sky-600/40 bg-sky-50 px-1.5 py-0.5 text-[10px] font-medium uppercase tracking-wide text-sky-950 dark:border-sky-500/40 dark:bg-sky-950/40 dark:text-sky-50">
                  Programado
                </span>
              ) : null}
              <span className={cn(isDeleted && "line-through")}>{text}</span>
            </td>
          );
        })}
        {showActions ? (
          <td className="whitespace-nowrap px-3 py-2 text-right no-underline">
            {isDeleted ? (
              onView ? (
                <button
                  type="button"
                  className="text-xs font-medium text-[var(--brand)] hover:underline"
                  onClick={onView}
                >
                  Ver
                </button>
              ) : (
                <span className="text-[11px] text-[var(--muted-foreground)]">
                  Solo lectura
                </span>
              )
            ) : (
              <>
                {canView ? (
                  <button
                    type="button"
                    className="mr-2 text-xs font-medium text-[var(--brand)] hover:underline"
                    onClick={onView ?? onEdit}
                  >
                    Ver
                  </button>
                ) : null}
                {canEdit ? (
                  <button
                    type="button"
                    className="mr-2 text-xs font-medium text-[var(--brand)] hover:underline"
                    onClick={onEdit}
                  >
                    Editar
                  </button>
                ) : null}
                {onMarkPaid ? (
                  <button
                    type="button"
                    disabled={saving}
                    className="mr-2 text-xs font-medium text-[var(--brand)] hover:underline disabled:opacity-50"
                    onClick={onMarkPaid}
                  >
                    Marcar como pagado
                  </button>
                ) : null}
                {onToggleActive ? (
                  <button
                    type="button"
                    disabled={saving}
                    className="mr-2 text-xs font-medium text-[var(--brand)] hover:underline disabled:opacity-50"
                    onClick={onToggleActive}
                  >
                    {row.activo === false || row.active === false
                      ? "Activar"
                      : "Pausar"}
                  </button>
                ) : null}
                {canEdit && writableResource && !isProjected ? (
                  <button
                    type="button"
                    disabled={saving}
                    className="text-xs text-red-700 hover:underline disabled:opacity-50"
                    onClick={onDeleteMirror}
                  >
                    Eliminar
                  </button>
                ) : null}
              </>
            )}
          </td>
        ) : null}
      </tr>
      {resource === "productos" && open && hasRealVariants ? (
        <tr className="bg-[var(--muted)]/25">
          <td
            colSpan={
              columns.length + 1 + (showActions ? 1 : 0)
            }
            className="px-4 py-3"
          >
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-[var(--muted-foreground)]">
              Variantes e inventario
            </p>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead>
                  <tr className="text-[var(--muted-foreground)]">
                    <th className="px-2 py-1">Nombre</th>
                    <th className="px-2 py-1">SKU</th>
                    <th className="px-2 py-1">Precio</th>
                    <th className="px-2 py-1">Costo</th>
                    <th className="px-2 py-1">Inventario</th>
                  </tr>
                </thead>
                <tbody>
                  {variants.map((v) => (
                    <tr key={String(v.externalId ?? v.id)}>
                      <td className="px-2 py-1">
                        {formatCell("name", v.name)}
                      </td>
                      <td className="px-2 py-1">
                        {formatCell("sku", v.sku)}
                      </td>
                      <td className="px-2 py-1">
                        {formatCell("price", v.price)}
                      </td>
                      <td className="px-2 py-1">
                        {formatCell("cost", v.cost)}
                      </td>
                      <td className="px-2 py-1">
                        {formatInventoryLevels(v.inventory ?? [])}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
