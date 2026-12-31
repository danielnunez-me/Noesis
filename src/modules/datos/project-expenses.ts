import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import { expenses, recurringExpenses } from "@/lib/db/schema";
import {
  occurrencesInRange,
  projectionId,
  ymdFromUnknown,
} from "@/modules/datos/recurring-occurrences";

export type ExpenseListRow = {
  id: string;
  fecha: Date | string;
  categoria: string;
  concepto: string;
  descripcion: string;
  proveedor: string;
  metodoPago: string;
  monto: string | number;
  estado: string;
  comprobante: string;
  notas: string;
  deletedAt: Date | null;
  updatedAt: Date | null;
  recurrenteId: string | null;
  esProyectado: boolean;
  occurrenceDate: string | null;
};

function mapReal(r: typeof expenses.$inferSelect): ExpenseListRow {
  return {
    id: r.id,
    fecha: r.expenseDate,
    categoria: r.category,
    concepto: r.concept,
    descripcion: r.description ?? "—",
    proveedor: r.payee ?? "—",
    metodoPago: r.paymentMethod,
    monto: r.amount,
    estado: r.status,
    comprobante: r.receiptNumber ?? "—",
    notas: r.notes ?? "—",
    deletedAt: r.deletedAt,
    updatedAt: r.updatedAt,
    recurrenteId: r.recurringId,
    esProyectado: false,
    occurrenceDate: ymdFromUnknown(r.expenseDate),
  };
}

function matchesNeedle(row: ExpenseListRow, needle: string | null): boolean {
  if (!needle) return true;
  const hay = [
    row.concepto,
    row.descripcion,
    row.proveedor,
    row.comprobante,
    row.notas,
  ]
    .join(" ")
    .toLowerCase();
  return hay.includes(needle.replace(/%/g, ""));
}

/**
 * Real expenses in range + non-duplicate projections from active templates.
 * Does not insert rows.
 */
export async function loadGastosWithProjections(opts: {
  tenantId: string;
  includeDeleted: boolean;
  dateFrom: string;
  dateTo: string;
  needle: string | null;
  limit: number;
}): Promise<ExpenseListRow[]> {
  const db = getDb();
  const real = await db
    .select()
    .from(expenses)
    .where(
      and(
        eq(expenses.tenantId, opts.tenantId),
        opts.includeDeleted ? undefined : isNull(expenses.deletedAt),
      ),
    );

  const from = opts.dateFrom;
  const to = opts.dateTo;
  const realInRange = real.filter((r) => {
    const day = ymdFromUnknown(r.expenseDate);
    if (!day) return false;
    if (from && day < from) return false;
    if (to && day > to) return false;
    return true;
  });

  const occupied = new Set<string>();
  for (const r of real) {
    if (r.deletedAt && !opts.includeDeleted) continue;
    if (!r.recurringId) continue;
    const day = ymdFromUnknown(r.expenseDate);
    if (!day) continue;
    occupied.add(`${r.recurringId}|${day}`);
  }

  const mapped = realInRange.map(mapReal);

  if (from && to) {
    const templates = await db
      .select()
      .from(recurringExpenses)
      .where(
        and(
          eq(recurringExpenses.tenantId, opts.tenantId),
          isNull(recurringExpenses.deletedAt),
          eq(recurringExpenses.active, true),
        ),
      );

    for (const t of templates) {
      const dates = occurrencesInRange(
        {
          frequency: t.frequency,
          interval: t.interval,
          executionDay: t.executionDay,
          startDate: t.startDate,
          endDate: t.endDate,
          active: t.active,
        },
        from,
        to,
      );
      for (const day of dates) {
        if (occupied.has(`${t.id}|${day}`)) continue;
        mapped.push({
          id: projectionId(t.id, day),
          fecha: `${day}T12:00:00.000Z`,
          categoria: t.category,
          concepto: t.concept,
          descripcion: t.description ?? "—",
          proveedor: t.payee ?? "—",
          metodoPago: t.paymentMethod,
          monto: t.amount,
          estado: "programado",
          comprobante: "—",
          notas: t.notes ?? "—",
          deletedAt: null,
          updatedAt: t.updatedAt,
          recurrenteId: t.id,
          esProyectado: true,
          occurrenceDate: day,
        });
      }
    }
  }

  const needle = opts.needle
    ? opts.needle.replace(/%/g, "").toLowerCase()
    : null;
  const filtered = mapped.filter((r) => matchesNeedle(r, needle));
  filtered.sort((a, b) => {
    const da = ymdFromUnknown(a.fecha) ?? "";
    const db_ = ymdFromUnknown(b.fecha) ?? "";
    if (da !== db_) return db_.localeCompare(da);
    return String(a.concepto).localeCompare(String(b.concepto), "es");
  });
  return filtered.slice(0, opts.limit);
}

export function mapRecurringTemplate(t: typeof recurringExpenses.$inferSelect) {
  return {
    id: t.id,
    categoria: t.category,
    concepto: t.concept,
    descripcion: t.description ?? "—",
    proveedor: t.payee ?? "—",
    metodoPago: t.paymentMethod,
    monto: t.amount,
    frecuencia: t.frequency,
    intervalo: t.interval,
    diaEjecucion: t.executionDay,
    fechaInicio: t.startDate,
    fechaFin: t.endDate,
    activo: t.active,
    ultimaGeneracion: t.lastGeneratedAt,
    notas: t.notes ?? "—",
    deletedAt: t.deletedAt,
    updatedAt: t.updatedAt,
  };
}
