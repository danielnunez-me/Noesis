/**
 * Remembers suggestions the user left out in «Extraer gastos» and unchecks
 * similar ones next time. Compares normalized notes in code. No I/O, no AI.
 */
import { normalizeText, type ExpenseCandidate } from "./expense-extraction";

export type LearnedSkip = { id: string; note: string };

const set = (s: string) => new Set(s.trim().split(/\s+/));

/** Words that say nothing about what was paid for. */
const FILLER = set(`
  a al ante con contra de del desde e el ella ellas ellos en entre es esta este esto fue ha la las le les lo los
  mas me mi o para pero por que se su sus u un una unas uno unos y ya cada
  pago pagos paga pagar pague pagado pagada pagaron pagamos pagarle compra compras comprar compre comprado comprada
  compraron compramos gasto gastos tomado tomada tomo saque hacer hizo dado dada dio di correspondiente
  bar negocio local
  unidad unidades unid und uds paquete paquetes paq fardo fardos fsrdo caja cajas libra libras lb lbs kilo kilos kg
  litro litros lt galon galones gl docena docenas rollo rollos lata latas par pares onza onzas oz ml
  peso pesos rd dop usd precio total
  dos tres cuatro cinco seis siete ocho nueve diez
  grande grandes pequeno pequena pequenos pequenas mediano mediana medianos medianas
  hoy ayer manana dia dias fecha semana mes
  lunes martes miercoles jueves viernes sabado domingo
  enero febrero marzo abril mayo junio julio agosto septiembre setiembre octubre noviembre diciembre`);

const ALIASES: Record<string, string> = {
  garrafon: "botellon",
  bidon: "botellon",
  facturadora: "facturador",
  facturero: "facturador",
  facturado: "facturador",
  suplidora: "surtidora",
  sultidora: "surtidora",
  mistol: "mistolin",
};

/** Folds plurals and gender endings: "botellones" → "botellon", "negras" → "negr". */
function stem(w: string): string {
  let s = w;
  if (s.length > 4 && s.endsWith("ces")) s = `${s.slice(0, -3)}z`;
  else if (s.length > 3 && s.endsWith("s")) s = s.slice(0, -1);
  s = ALIASES[w] ?? ALIASES[s] ?? ALIASES[s.replace(/e$/, "")] ?? s;
  return s.length > 4 ? s.replace(/[aeo]$/, "") : s;
}

/** Meaningful words of a note, without quantities, prices, dates or filler. */
export function noteTokens(note: string): string[] {
  const t = normalizeText(note)
    .replace(/#/g, " ")
    .replace(/\b(este )?dinero( fue)?( tomado| sacado)?(?= (para|de|a)\b)/g, " ")
    .replace(/\bse le (quito|cobro|descuento|resto) (el|un|la)?\b/g, " ")
    .replace(/\b(agua (de |en )?)?(botellon|garrafon|bidon)(es)?( de agua)?\b|\bgalon(es)? de agua\b/g, "botellon")
    .replace(/\blava ?platos?\b/g, "lavaplatos")
    .replace(/\bzafa ?co[nm]\b/g, "zafacon")
    .replace(/\b(pago )?(via |por |en |con )?(transferencia|efectivo|contado)\b/g, " ");
  const out = new Set<string>();
  for (const w of t.split(" ")) {
    if (w.length < 2 || /\d/.test(w) || FILLER.has(w)) continue;
    out.add(stem(w));
  }
  return [...out].sort();
}

export const noteSignature = (note: string) => noteTokens(note).join(" ");

function oneEditApart(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const x = a.slice(i);
  const y = b.slice(i);
  return (
    x.slice(1) === y.slice(1) ||
    x.slice(1) === y ||
    x === y.slice(1) ||
    (x[0] === y[1] && x[1] === y[0] && x.slice(2) === y.slice(2))
  );
}

/** A single typo inside a long word. */
const typo = (a: string, b: string) => Math.min(a.length, b.length) >= 6 && a[0] === b[0] && oneEditApart(a, b);

/**
 * Conservative: both notes must have the same meaningful words, in any order,
 * tolerating one typo. «propina» does not match «propina por tarjeta».
 */
export function similarTokens(a: string[], b: string[]): boolean {
  if (!a.length || a.length !== b.length) return false;
  const onlyA = a.filter((w) => !b.includes(w));
  if (!onlyA.length) return true;
  if (onlyA.length > 1) return false;
  const onlyB = b.filter((w) => !a.includes(w));
  return onlyB.length === 1 && typo(onlyA[0], onlyB[0]);
}

const short = (s: string) => (s.length > 60 ? `${s.slice(0, 59).trimEnd()}…` : s);

export function skipReason(note: string, learned: string): string {
  return normalizeText(note) === normalizeText(learned)
    ? "Omitiste este mismo gasto en una extracción anterior"
    : `Parecido a «${short(learned)}», que omitiste antes`;
}

function indexSkips<T extends { note: string }>(skips: T[]) {
  const rows = skips.map((s) => ({ s, tokens: noteTokens(s.note) }));
  return (tokens: string[]) => rows.filter((r) => similarTokens(tokens, r.tokens)).map((r) => r.s);
}

/** Unchecks suggestions similar to one the user skipped before. */
export function applyLearnedSkips(rows: ExpenseCandidate[], skips: LearnedSkip[]): ExpenseCandidate[] {
  if (!skips.length) return rows;
  const find = indexSkips(skips);
  return rows.map((r) => {
    if (!r.suggested) return r;
    const [match] = find(noteTokens(r.original));
    return match ? { ...r, suggested: false, learned: true, reason: skipReason(r.original, match.note) } : r;
  });
}

/**
 * Decides what one confirmation changes. Importing a note forgets similar
 * skips and outweighs a similar skip in the same batch.
 * `skipped` holds only suggestions the user was shown and left unchecked.
 */
export function planLearning(
  known: LearnedSkip[],
  imported: string[],
  skipped: ExpenseCandidate[],
): { forget: string[]; learn: { signature: string; candidate: ExpenseCandidate }[] } {
  const accepted = indexSkips(imported.map((note) => ({ note })));
  const forget = known.filter((k) => accepted(noteTokens(k.note)).length).map((k) => k.id);
  const kept = indexSkips(known.filter((k) => !forget.includes(k.id)));
  const learn: { signature: string; candidate: ExpenseCandidate; tokens: string[] }[] = [];
  for (const candidate of skipped) {
    if (!candidate.suggested || candidate.possibleDuplicate) continue;
    const tokens = noteTokens(candidate.original);
    if (!tokens.length || accepted(tokens).length || kept(tokens).length) continue;
    if (learn.some((l) => similarTokens(tokens, l.tokens))) continue;
    learn.push({ signature: tokens.join(" "), candidate, tokens });
  }
  return { forget, learn: learn.map(({ signature, candidate }) => ({ signature, candidate })) };
}
