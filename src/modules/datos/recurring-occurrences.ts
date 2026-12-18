/**
 * Recurring expense occurrence calculator (calendar dates, UTC noon storage).
 *
 * Quincenal: every 15 days × intervalo (not 1st/15th of the month).
 * Mensual/anual: diaEjecucion 1–31 clamped to the last day of short months.
 * Leap years: Feb 29 clamps to Feb 28 on non-leap years.
 */

export const RECURRING_FREQUENCIES = [
  "diario",
  "semanal",
  "quincenal",
  "mensual",
  "anual",
] as const;

export type RecurringFrequency = (typeof RECURRING_FREQUENCIES)[number];

export type RecurringTemplateLike = {
  frequency: string;
  interval?: number | null;
  executionDay?: number | null;
  startDate: Date | string;
  endDate?: Date | string | null;
  active?: boolean | null;
};

const MAX_STEPS = 4000;

export function isRecurringFrequency(v: string): v is RecurringFrequency {
  return (RECURRING_FREQUENCIES as readonly string[]).includes(v);
}

export function ymdFromUnknown(v: unknown): string | null {
  if (v == null || v === "") return null;
  if (typeof v === "string") {
    const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})/);
    if (m) return m[1];
  }
  const d = v instanceof Date ? v : new Date(String(v));
  if (Number.isNaN(d.getTime())) return null;
  return d.toISOString().slice(0, 10);
}

function parseYmd(ymd: string): { y: number; m: number; d: number } {
  const [y, m, d] = ymd.split("-").map(Number);
  return { y, m, d };
}

function formatYmd(y: number, m: number, d: number): string {
  return `${String(y).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

export function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function clampDay(year: number, month: number, day: number): number {
  const last = daysInMonth(year, month);
  if (!Number.isFinite(day) || day < 1) return 1;
  return Math.min(Math.floor(day), last);
}

function addDays(ymd: string, days: number): string {
  const { y, m, d } = parseYmd(ymd);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function weekdayUtc(ymd: string): number {
  const { y, m, d } = parseYmd(ymd);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function addMonthsClamped(
  ymd: string,
  months: number,
  dayOfMonth: number,
): string {
  const { y, m } = parseYmd(ymd);
  const total = y * 12 + (m - 1) + months;
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  return formatYmd(ny, nm, clampDay(ny, nm, dayOfMonth));
}

function inInclusive(ymd: string, from: string, to: string): boolean {
  return ymd >= from && ymd <= to;
}

/**
 * Occurrence dates (YYYY-MM-DD) for one template inside [desde, hasta].
 * Does not insert rows. Paused / deleted callers should skip this.
 */
export function occurrencesInRange(
  template: RecurringTemplateLike,
  desde: string,
  hasta: string,
): string[] {
  if (template.active === false) return [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(desde) || !/^\d{4}-\d{2}-\d{2}$/.test(hasta)) {
    return [];
  }
  if (hasta < desde) return [];

  const start = ymdFromUnknown(template.startDate);
  if (!start) return [];
  const end = ymdFromUnknown(template.endDate ?? null);
  const freq = String(template.frequency ?? "").trim().toLowerCase();
  if (!isRecurringFrequency(freq)) return [];

  const interval = Math.max(1, Math.floor(Number(template.interval ?? 1) || 1));
  const windowFrom = start > desde ? start : desde;
  const windowTo = end && end < hasta ? end : hasta;
  if (windowTo < windowFrom) return [];

  const out: string[] = [];
  const push = (ymd: string) => {
    if (ymd < start) return;
    if (end && ymd > end) return;
    if (!inInclusive(ymd, desde, hasta)) return;
    if (out[out.length - 1] === ymd) return;
    out.push(ymd);
  };

  if (freq === "diario" || freq === "quincenal") {
    const stepDays = (freq === "quincenal" ? 15 : 1) * interval;
    // Jump near the window without scanning from far-past starts.
    let cursor = start;
    if (cursor < windowFrom) {
      const startMs = Date.parse(`${start}T00:00:00.000Z`);
      const fromMs = Date.parse(`${windowFrom}T00:00:00.000Z`);
      const deltaDays = Math.floor((fromMs - startMs) / 86_400_000);
      const steps = Math.floor(deltaDays / stepDays);
      cursor = addDays(start, steps * stepDays);
    }
    for (let i = 0; i < MAX_STEPS; i++) {
      if (cursor > windowTo) break;
      push(cursor);
      cursor = addDays(cursor, stepDays);
    }
    return out;
  }

  if (freq === "semanal") {
    const wanted =
      template.executionDay != null &&
      Number.isFinite(Number(template.executionDay))
        ? ((Math.floor(Number(template.executionDay)) % 7) + 7) % 7
        : weekdayUtc(start);
    let cursor = start;
    const delta = (wanted - weekdayUtc(cursor) + 7) % 7;
    cursor = addDays(cursor, delta);
    const stepDays = 7 * interval;
    if (cursor < windowFrom) {
      const startMs = Date.parse(`${cursor}T00:00:00.000Z`);
      const fromMs = Date.parse(`${windowFrom}T00:00:00.000Z`);
      const deltaDays = Math.floor((fromMs - startMs) / 86_400_000);
      const steps = Math.ceil(deltaDays / stepDays);
      cursor = addDays(cursor, steps * stepDays);
    }
    for (let i = 0; i < MAX_STEPS; i++) {
      if (cursor > windowTo) break;
      push(cursor);
      cursor = addDays(cursor, stepDays);
    }
    return out;
  }

  if (freq === "mensual") {
    const startParts = parseYmd(start);
    const day =
      template.executionDay != null &&
      Number.isFinite(Number(template.executionDay))
        ? Math.floor(Number(template.executionDay))
        : startParts.d;
    let cursor = formatYmd(
      startParts.y,
      startParts.m,
      clampDay(startParts.y, startParts.m, day),
    );
    if (cursor < start) {
      cursor = addMonthsClamped(cursor, interval, day);
    }
    for (let i = 0; i < MAX_STEPS; i++) {
      if (cursor > windowTo) break;
      push(cursor);
      cursor = addMonthsClamped(cursor, interval, day);
    }
    return out;
  }

  // anual
  const startParts = parseYmd(start);
  const day =
    template.executionDay != null &&
    Number.isFinite(Number(template.executionDay))
      ? Math.floor(Number(template.executionDay))
      : startParts.d;
  let year = startParts.y;
  let cursor = formatYmd(
    year,
    startParts.m,
    clampDay(year, startParts.m, day),
  );
  if (cursor < start) {
    year += interval;
    cursor = formatYmd(year, startParts.m, clampDay(year, startParts.m, day));
  }
  for (let i = 0; i < MAX_STEPS; i++) {
    if (cursor > windowTo) break;
    push(cursor);
    year += interval;
    cursor = formatYmd(year, startParts.m, clampDay(year, startParts.m, day));
  }
  return out;
}

export function projectionId(templateId: string, occurrenceYmd: string): string {
  return `proj:${templateId}:${occurrenceYmd}`;
}

export function parseProjectionId(
  id: string,
): { templateId: string; occurrenceYmd: string } | null {
  const m = /^proj:([^:]+):(\d{4}-\d{2}-\d{2})$/.exec(id.trim());
  if (!m) return null;
  return { templateId: m[1], occurrenceYmd: m[2] };
}
