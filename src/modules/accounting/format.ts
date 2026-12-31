/** Deterministic es-VE style formatting, safe for WinAnsi PDF fonts. */

function group(int: string): string {
  return int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function formatMoney(value: number): string {
  const cents = Math.round(value * 100);
  const abs = Math.abs(cents);
  const body = `${group(String(Math.floor(abs / 100)))},${String(abs % 100).padStart(2, "0")}`;
  return cents < 0 ? `-${body}` : body;
}

export function formatCount(value: number): string {
  return group(String(Math.round(value)));
}

export function formatPercent(value: number): string {
  const fixed = (Math.round(value * 100) / 100).toFixed(2);
  const [int, dec] = fixed.replace("-", "").split(".");
  const trimmed = dec.replace(/0+$/, "");
  const sign = fixed.startsWith("-") && Number(fixed) !== 0 ? "-" : "";
  return `${sign}${group(int)}${trimmed ? `,${trimmed}` : ""}%`;
}

export function formatDay(ymd: string): string {
  const [y, m, d] = ymd.split("-");
  return `${d}/${m}/${y}`;
}

const MONTHS = [
  "Enero",
  "Febrero",
  "Marzo",
  "Abril",
  "Mayo",
  "Junio",
  "Julio",
  "Agosto",
  "Septiembre",
  "Octubre",
  "Noviembre",
  "Diciembre",
];

export function formatMonth(ym: string): string {
  const [y, m] = ym.split("-");
  return `${MONTHS[Number(m) - 1]} ${y}`;
}

export function formatDateTime(at: Date, timeZone: string): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.day}/${parts.month}/${parts.year} ${parts.hour}:${parts.minute} (${timeZone})`;
}
