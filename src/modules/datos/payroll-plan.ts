/**
 * Shared rules for Nómina Fija and Gastos de Personal (client + server safe).
 * Schedules reuse the recurring-expense occurrence engine.
 */
import {
  occurrencesInRange,
  ymdFromUnknown,
} from "@/modules/datos/recurring-occurrences";

export type Option = { value: string; label: string };

export const FIXED_PAYROLL_FREQUENCIES = [
  "diario",
  "semanal",
  "quincenal",
  "mensual",
] as const;

export const STAFF_EXPENSE_FREQUENCIES = [
  "unico",
  ...FIXED_PAYROLL_FREQUENCIES,
  "anual",
] as const;

export const FREQUENCY_LABELS: Record<string, string> = {
  unico: "Única (fecha puntual)",
  diario: "Diaria",
  semanal: "Semanal",
  quincenal: "Quincenal (cada 15 días)",
  mensual: "Mensual",
  anual: "Anual",
};

export const PAYROLL_PAYMENT_METHODS: Option[] = [
  { value: "transferencia", label: "Transferencia" },
  { value: "efectivo", label: "Efectivo" },
  { value: "cheque", label: "Cheque" },
  { value: "otro", label: "Otro" },
];

export const STAFF_EXPENSE_CATEGORIES: Option[] = [
  { value: "seguro_medico", label: "Seguro médico" },
  { value: "seguro_social", label: "Seguro social" },
  { value: "comida", label: "Comida" },
  { value: "transporte", label: "Transporte" },
  { value: "bonos", label: "Bonos" },
  { value: "beneficios", label: "Beneficios fijos" },
  { value: "otros", label: "Otros" },
];

export const RECURRING_STATUSES = ["activo", "inactivo"] as const;
export const ONE_OFF_STATUSES = ["pendiente", "pagado"] as const;
export const STAFF_EXPENSE_STATUSES = [
  ...ONE_OFF_STATUSES,
  ...RECURRING_STATUSES,
] as const;

export const GENERAL_STAFF_LABEL = "General";

export function frequencyOptions(values: readonly string[]): Option[] {
  return values.map((value) => ({
    value,
    label: FREQUENCY_LABELS[value] ?? value,
  }));
}

export function statusOptions(values: readonly string[]): Option[] {
  return values.map((value) => ({
    value,
    label: value.charAt(0).toUpperCase() + value.slice(1),
  }));
}

export function staffExpenseStatuses(frequency: string): readonly string[] {
  return frequency === "unico" ? ONE_OFF_STATUSES : RECURRING_STATUSES;
}

export function staffCategoryLabel(value: string): string {
  return (
    STAFF_EXPENSE_CATEGORIES.find((c) => c.value === value)?.label ?? value
  );
}

/** YYYY-MM-DD in the business timezone. */
export function businessToday(now: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Caracas",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

function addDays(ymd: string, days: number): string {
  const d = new Date(`${ymd}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** First scheduled day on or after `today`. */
export function nextPaymentDate(
  frequency: string,
  anchor: Date | string | null | undefined,
  today: string = businessToday(),
): string | null {
  const start = ymdFromUnknown(anchor);
  if (!start) return null;
  const from = start > today ? start : today;
  // 366 days always contains the next occurrence of any supported frequency.
  return (
    occurrencesInRange(
      { frequency, startDate: start },
      from,
      addDays(from, 366),
    )[0] ?? null
  );
}

/**
 * Whether a staff expense falls inside [from, to]. One-off rows match on
 * their date; recurring rows match when any occurrence is inside the range.
 */
export function staffExpenseInRange(
  frequency: string,
  date: unknown,
  from: string,
  to: string,
): boolean {
  if (!from && !to) return true;
  const day = ymdFromUnknown(date);
  if (!day) return false;
  if (frequency === "unico") {
    return (!from || day >= from) && (!to || day <= to);
  }
  if (!to) return true;
  const start = from && from > day ? from : day;
  if (start > to) return false;
  const horizon = addDays(start, 366);
  return (
    occurrencesInRange(
      { frequency, startDate: day },
      start,
      to < horizon ? to : horizon,
    ).length > 0
  );
}

/** Keep the stored anchor when the schedule was not edited, so a day-31
 * schedule shown as Feb 28 keeps returning to day 31. */
export function resolveAnchor(input: {
  submitted: string;
  frequency: string;
  existing?: { anchor: string; frequency: string } | null;
  today?: string;
}): string {
  const { submitted, frequency, existing } = input;
  if (!existing || existing.frequency !== frequency) return submitted;
  if (submitted === existing.anchor) return existing.anchor;
  const shown = nextPaymentDate(frequency, existing.anchor, input.today);
  return submitted === shown ? existing.anchor : submitted;
}
