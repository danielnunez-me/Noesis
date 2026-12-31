/** Shared configuration for Generar Contabilidad (client + server safe). */
import { z } from "zod";

export const ACCOUNTING_SOURCES = [
  {
    key: "sales",
    label: "Ventas / recibos",
    hint: "Ingresos por recibos, descontando reembolsos e impuestos.",
  },
  {
    key: "purchases",
    label: "Compras",
    hint: "Órdenes de compra recibidas, con sus costos adicionales.",
  },
  {
    key: "expenses",
    label: "Gastos / egresos",
    hint: "Egresos pagados dentro del período.",
  },
  {
    key: "payroll",
    label: "Nómina fija / pagos",
    hint: "Pagos de nómina fija y pagos manuales ya realizados.",
  },
  {
    key: "staffExpenses",
    label: "Gastos de personal",
    hint: "Seguros, comida, transporte y beneficios pagados.",
  },
  {
    key: "partners",
    label: "División de beneficios",
    hint: "Reparto de la utilidad neta según el porcentaje de cada socio.",
  },
] as const;

export type AccountingSource = (typeof ACCOUNTING_SOURCES)[number]["key"];
export type CostBasis = "cogs" | "purchases";

export const DEFAULT_COST_BASIS: CostBasis = "cogs";

export const COST_BASIS_LABELS: Record<CostBasis, string> = {
  cogs: "Costo de lo vendido (recibos)",
  purchases: "Compras del período",
};

const MAX_RANGE_DAYS = 366 * 5;

export function isValidDay(v: string): boolean {
  if (!/^(19|2\d)\d{2}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function rangeDays(from: string, to: string): number {
  return (
    Math.round(
      (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) /
        86_400_000,
    ) + 1
  );
}

export type AccountingConfig = {
  from: string;
  to: string;
  include: Record<AccountingSource, boolean>;
  /** Only applies when both sales and purchases are included. */
  costBasis: CostBasis;
};

export function defaultInclude(): Record<AccountingSource, boolean> {
  return {
    sales: true,
    purchases: true,
    expenses: true,
    payroll: true,
    staffExpenses: true,
    partners: true,
  };
}

export function configError(c: AccountingConfig): string | null {
  if (!isValidDay(c.from)) return "Indica una fecha de inicio válida.";
  if (!isValidDay(c.to)) return "Indica una fecha de fin válida.";
  if (c.to < c.from) {
    return "La fecha de fin debe ser igual o posterior a la de inicio.";
  }
  if (rangeDays(c.from, c.to) > MAX_RANGE_DAYS) {
    return "El período no puede superar 5 años.";
  }
  const anyMoney = ACCOUNTING_SOURCES.some(
    (s) => s.key !== "partners" && c.include[s.key],
  );
  if (!anyMoney) return "Selecciona al menos un tipo de ingreso o egreso.";
  return null;
}

const schema = z.object({
  from: z.string(),
  to: z.string(),
  include: z.object({
    sales: z.boolean(),
    purchases: z.boolean(),
    expenses: z.boolean(),
    payroll: z.boolean(),
    staffExpenses: z.boolean(),
    partners: z.boolean(),
  }),
  costBasis: z.enum(["purchases", "cogs"]).default(DEFAULT_COST_BASIS),
});

export function parseAccountingConfig(
  body: unknown,
): { config: AccountingConfig } | { error: string } {
  const parsed = schema.safeParse(body);
  if (!parsed.success) return { error: "Configuración del reporte inválida." };
  const error = configError(parsed.data);
  return error ? { error } : { config: parsed.data };
}
