/**
 * Pure rules for «Extraer gastos». Finds possible expenses in shift cash
 * payouts and purchase orders and classifies them by keywords. No I/O, no AI.
 */
import { boMoney } from "@/modules/integrations/loyverse/backoffice/units";
import { asNumber } from "@/modules/integrations/loyverse/backoffice/types";

type Json = Record<string, unknown>;

export type ExpenseSourceKind = "turno" | "orden_compra";

export const EXPENSE_SOURCE_LABELS: Record<ExpenseSourceKind, string> = {
  turno: "Turno",
  orden_compra: "Orden de compra",
};

export const MAX_CONCEPT_LENGTH = 120;
/** Longest range one preview may cover. */
export const MAX_RANGE_DAYS = 731;
export const MAX_IMPORT_ITEMS = 2000;

export type ExpenseCandidate = {
  /** `${sourceKind}:${sourceId}` */
  key: string;
  sourceKind: ExpenseSourceKind;
  sourceId: string;
  /** Calendar day (YYYY-MM-DD) in the business timezone. */
  day: string;
  /** Purchase order number. */
  reference: string | null;
  /** Supplier or cashier. */
  party: string | null;
  original: string;
  concept: string;
  category: string;
  amount: number;
  paymentMethod: string;
  suggested: boolean;
  reason: string;
  /** Unchecked because a similar expense is already recorded. */
  possibleDuplicate?: boolean;
  /** Unchecked because the user skipped a similar note before. */
  learned?: boolean;
};

export type Classification = { suggested: boolean; category: string; reason: string };

// ------------------------------------------------------------ classification

export function normalizeText(v: unknown): string {
  return String(v ?? "")
    .normalize("NFD")
    .replace(/[\p{M}\u200b-\u200f\u2060\ufeff]/gu, "")
    .toLowerCase()
    // Cashiers often type ";" instead of "ñ".
    .replace(/([a-z]);([a-z])/g, "$1n$2")
    .replace(/(\d)([a-z])/g, "$1 $2")
    .replace(/([a-z])(\d)/g, "$1 $2")
    .replace(/[^a-z0-9#]+/g, " ")
    .trim();
}

const words = (list: string) => new RegExp(`\\b(?:${list.replace(/\s*\n\s*/g, "")})\\b`);

type Rule = { re: RegExp; category: string; reason: string };

const TEST = /^(test|testing|prueba|pruebas)$/;

const PAYROLL: Rule = {
  re: words(`nominas?|n?sueldos?|salarios?|quincena|liquidacion|prestaciones|vacaciones|regalia|aguinaldo|adelanto|
    comision(es)?|porciento|por ci?e[rn]to|porcentaje|bonos?|bonificacion|horas? extras?|tss|
    pago de \\w+ por (los |las |el |la )?(\\w+ )?(dias?|horas?|semanas?|turnos?)`),
  category: "nomina",
  reason: "Nómina: se gestiona en Personal",
};
const STAFF: Rule = {
  re: words(`comida (mensual )?(de )?(los |las |del )?(empleados?|personal|equipo)|comida mensual|
    (almuerzo|cena|desayuno)s? (de )?(los |las |del )?(empleados?|personal|equipo)|canastas?`),
  category: "nomina",
  reason: "Gasto de personal: se gestiona en Personal",
};
const LOAN: Rule = {
  re: words(`prestamos?|prestad[oa]s?|prest[oe]|se le debi?an?|se le debe|deuda|debia|reembolso|devolucion|fiado|
    apuntar|anotar|cobrar|pagara`),
  category: "otros",
  reason: "Préstamo, deuda o compra por cuenta de otro",
};
const INVOICE: Rule = {
  re: words(`facturas?|abono|proveedor(es)?|suplidor(es)?|orden de compra|registrad[ao]|en el sistema|verificar sistema`),
  category: "proveedores",
  reason: "Pago de factura o compra registrada aparte",
};
const CASH_MOVE: Rule = {
  re: words(`cambio (de )?(monedas?|billetes?|sencillo|menudo)|monedas|menudo|sencillo|depositos?|
    retiro|retirad[oa]|cuadre|descuadre|error|sin querer|condundi|confundi|me equivoque|fondo de caja|dividendos?|socios?`),
  category: "otros",
  reason: "Movimiento de caja, no es un gasto",
};
const CARD: Rule = {
  re: words(`tarjetas?|verifone|se le (quito|cobro) el`),
  category: "otros",
  reason: "Liquidación de cobros con tarjeta",
};
const PERSONAL: Rule = {
  re: words(`casa(?! del? )|gastos? personal(es)?|perros?|cine|juguetes?|mudanza|yipeta`),
  category: "otros",
  reason: "Parece un gasto personal",
};
const RECURRING: Rule = {
  re: words(`alquiler|renta|luz|electricidad|energia|internet|telefono|cable|spotif\\w*|musica|suscripcion|
    sistema( pos| ponche| bar| bad)?|seguros?|impuestos?|dgii|itbis`),
  category: "servicios",
  reason: "Servicio fijo: suele registrarse como gasto recurrente",
};
const GOODS: Rule = {
  re: words(`mercancias?|mercaderia|inventario|compras? (para |del |de |en )?(el )?(bar|negocio|local)|
    (hacer|para) compras?|compras?`),
  category: "proveedores",
  reason: "Compra de mercancía: se registra en Órdenes de compra",
};

const DRINKS: Rule = {
  re: words(`pinas?|pina colada|limon(es)?|limines|lima|h?ierba ?buena|yerba ?buena|menta|fresas?|naranjas?|chinol\\w*|
    maracuya|frutas?|mangos?|guayaba|tamarindo|sandia|melon|lechosa|papaya|manzanas?|uvas?|kiwi|cerezas?|cherr(y|ies)|
    aceitunas?|pulpas?|zumos?|jugos?|concentrados?|coco|azucar|miel|sirop\\w*|sirod|jarabes?|grenadine|granadin[ae]|
    gren|sal|canela( sobres?)?|anis|vainilla|jengibre|mixers?|ingredientes?|tragos?|trsgos|coctel(es)?|cocktail|
    vasos?|copas?|so[rl]?b?e?r?tes?|calimetes?|pitillos?|pajillas?|palillos?|agitador(es)?|
    removedor(es)?|sombrillas?|hielo|
    romo|ron|rones|licor(es)?|bebidas?|cervezas?|vinos?|sidra|champan\\w*|vodka|ginebra|gin|tequilas?|whisk(e)?y|
    anejo|extra ?viejo|carta dorada|mamajuana|triple (sec|c)|curacao|barcelo\\w*|brugal|macori[xs]|stoli\\w*|
    ti[sc]?ca[zsr]|cuervo|cuerno|tanqueray|baileys?|rossi|fronteras?|la fuerza|loko|principe|
    refrescos?|resfres?cos?|resfreco|soda|tonica|coca ?cola|pepsi|[sd]pray|malt?h?a|morena|gatorade|botellas?|
    agua(?! oxigenada)`),
  category: "proveedores",
  reason: "Ingrediente o consumible de tragos: ya está en el costo de venta",
};

const TIPS: Rule = { re: words("propinas?"), category: "propinas", reason: "Pago de propina" };
const WATER: Rule = {
  re: words(`(agua (de |en )?)?botellon(es)?( de agua)?|garrafon(es)?( de agua)?|bidon(es)?( de agua)?|galon(es)? de agua`),
  category: "insumos",
  reason: "Agua para consumo interno",
};
const TOOLS: Rule = {
  re: words(`(corta|pela|saca|exprimidor|rallador|picador)( de)? \\w+|saleros?( para sal)?|destapador(es)?|
    destapa ?corchos?|sacacorchos?|abridor(es)?|cuchill\\w*|tijeras?|hieleras?|cocteleras?|colador(es)?|jarras?|
    bandejas?|tablas? de picar|pala|carretilla|detector de (dinero|billetes)( falsos?)?`),
  category: "insumos",
  reason: "Utensilio de trabajo",
};
const CLEANING: Rule = {
  re: words(`limpieza|limpia\\w*|limpiador(es)?|mistolin|mistolin\\w*|cloro|detergentes?|jabon(es)?|lava ?platos?|
    desinfectantes?|desgrasante|fabuloso|mistol|suapes?|suaper|mopa|escob\\w*|recogedor|esponjas?|brillo|fregador|
    fregar|ambientador(es)?|desodorante ambiental|aromatizante|(papel )?toallas?|microfibra|trapos?|panos?|wipes?|guaipel|
    papel (higienico|sanitario|de bano)|insecticida|baygon|raid|mos[tq]u?i[ct]os?|mosticos?|fumigacion|
    fundas? (de |para |del )?(basura|zafa ?co[nm])|zafa ?co[nm]|basura`),
  category: "limpieza",
  reason: "Producto de limpieza",
};
const SUPPLIES: Rule = {
  re: words(`insumos?|fundas?|bolsas?|servilletas?|papel(es|itos)?( termico| #? ?\\d+)?|guantes?|mascarillas?|
    cubrebocas|desechables?|platos?|tenedor(es)?|cucharas?|cubiertos?|envases?|aluminio|film|
    facturador(a|es|as)?|facturero|facturado|talonarios?( de)?( facturas?)?|recibos?|libretas?|cuadernos?|sobres?|
    lapiceros?|lapiz|lapices|boligrafos?|marcador(es)?|cartuchos?|tinta|toner|grapa\\w*|cinta|taipe|tape|
    calculadora|papeleria|menus?|pilas?|baterias?|velas?|fosforos?|
    botiquin|farmacia|curitas?|acetaminof?p?hen|acetaminofen|agua oxigenada|algodon|alcohol`),
  category: "insumos",
  reason: "Insumo operativo",
};
const MAINTENANCE: Rule = {
  re: words(`mantenimiento|reparacion|reparar|arreglo|arreglar|mano de obra|plomer\\w*|electricista|ferreteria|
    pintura|brochas?|pincel|cemento|silicon\\w*|bombillos?|bombillas?|lamparas?|candados?|llaves?|cerrajer\\w*|
    extintor(es)?|alarma|camaras?|dvr|ups|protector(es)?|canaletas?|letrero|fregadero|aire acondicionado|gas`),
  category: "mantenimiento",
  reason: "Mantenimiento o reparación",
};
const TRANSPORT: Rule = {
  re: words(`transporte|flete|delivery|envio|mensajer\\w*|gasolina|combustible|gasoil|pasajes?|motoconcho|concho|
    taxi|uber|peaje|parqueo|logi[cp]\\w*`),
  category: "transporte",
  reason: "Transporte",
};
const UNIFORM: Rule = {
  re: words(`uniformes?|camisas?|bordados?|delantal(es)?|gorras?`),
  category: "otros",
  reason: "Uniformes",
};

const hit = (r: Rule, suggested: boolean): Classification => ({ suggested, category: r.category, reason: r.reason });
const strip = (t: string, r: Rule) => t.replace(new RegExp(r.re.source, "g"), " ");
const UNKNOWN: Classification = { suggested: false, category: "otros", reason: "Sin clasificar: revísalo" };

/** "40 unidad pila" is a typo for piña; batteries come in small counts. */
function fixTypos(t: string): string {
  return t
    .replace(/\b(\d+) unidad(es)? (de )?pilas?\b/, (m, n) => (Number(n) >= 10 ? "pina" : m))
    .replace(/\b(fundas?|bolsas?|sacos?) (de )?hielo\b/g, "hielo");
}

function classifyItems(t: string): Classification | null {
  const tip = TIPS.re.test(t);
  let rest = strip(t, TIPS);
  const found: Rule[] = tip ? [TIPS] : [];
  for (const r of [WATER, TOOLS, CLEANING, SUPPLIES, MAINTENANCE, TRANSPORT, UNIFORM]) {
    if (r.re.test(rest)) {
      found.push(r);
      rest = strip(rest, r);
    }
  }
  const drinks = DRINKS.re.test(rest);
  if (drinks && found.length) {
    return { suggested: false, category: found[0].category, reason: "Mezcla gastos con insumos de tragos: revísalo" };
  }
  if (drinks) return hit(DRINKS, false);
  return found.length ? hit(found[0], true) : null;
}

function classifyShift(t: string): Classification {
  if (PAYROLL.re.test(t)) return hit(PAYROLL, false);
  if (STAFF.re.test(t)) return hit(STAFF, false);
  if (LOAN.re.test(t)) return hit(LOAN, false);
  if (INVOICE.re.test(strip(t, SUPPLIES))) return hit(INVOICE, false);
  if (CASH_MOVE.re.test(t)) return hit(CASH_MOVE, false);
  if (!TIPS.re.test(t) && CARD.re.test(t)) return hit(CARD, false);
  if (PERSONAL.re.test(t)) return hit(PERSONAL, false);
  if (RECURRING.re.test(t)) return hit(RECURRING, false);
  return classifyItems(t) ?? (GOODS.re.test(t) ? hit(GOODS, false) : UNKNOWN);
}

function classifyPurchase(t: string): Classification {
  if (PAYROLL.re.test(t)) return hit(PAYROLL, false);
  if (STAFF.re.test(t)) return hit(STAFF, false);
  if (LOAN.re.test(t)) return hit(LOAN, false);
  if (PERSONAL.re.test(t)) return hit(PERSONAL, false);
  if (RECURRING.re.test(t)) return hit(RECURRING, false);
  return classifyItems(t) ?? UNKNOWN;
}

export function classifyExpense(kind: ExpenseSourceKind, note: string): Classification {
  const t = fixTypos(normalizeText(note));
  if (!t) return { suggested: false, category: "otros", reason: "Sin nota: revísalo" };
  if (TEST.test(t)) return { suggested: false, category: "otros", reason: "Registro de prueba" };
  return kind === "turno" ? classifyShift(t) : classifyPurchase(t);
}

// ------------------------------------------------------------ extraction

const clean = (v: unknown) =>
  v == null ? "" : String(v).replace(/[\u200b-\u200f\u2060\ufeff]/g, "").replace(/\s+/g, " ").trim();
const upper = (v: unknown) => clean(v).toUpperCase();
const list = (v: unknown): Json[] =>
  Array.isArray(v) ? v.filter((x): x is Json => Boolean(x) && typeof x === "object") : [];
const cents = (v: number) => Math.round(v * 100);

export function toConcept(original: string, fallback: string): string {
  const t = clean(original) || fallback;
  const c = t.charAt(0).toUpperCase() + t.slice(1);
  return c.length > MAX_CONCEPT_LENGTH ? `${c.slice(0, MAX_CONCEPT_LENGTH - 1).trimEnd()}…` : c;
}

function toDate(v: unknown): Date | null {
  if (v == null || v === "") return null;
  const d = v instanceof Date ? v : new Date(String(v));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Appends an occurrence counter so identical fallback ids stay distinct. */
function idMaker() {
  const seen = new Map<string, number>();
  return (base: string) => {
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}#${n}`;
  };
}

function candidate(
  c: Omit<ExpenseCandidate, "key" | "concept" | "category" | "suggested" | "reason">,
  fallback: string,
  cls: Classification,
): ExpenseCandidate {
  return { ...c, ...cls, key: `${c.sourceKind}:${c.sourceId}`, concept: toConcept(c.original, fallback) };
}

export type ShiftSource = {
  externalId: string;
  openedAt: Date | null;
  closedAt: Date | null;
  employeeId: string | null;
  cashMovements: unknown;
};

export function shiftCandidates(
  shift: ShiftSource,
  dayOf: (d: Date) => string,
  employeeName: (id: string) => string | undefined,
): ExpenseCandidate[] {
  const out: ExpenseCandidate[] = [];
  const nextId = idMaker();
  for (const m of list(shift.cashMovements)) {
    if (upper(m.type) !== "PAY_OUT") continue;
    const amount = cents(Math.abs(asNumber(m.money_amount) ?? 0));
    const at = toDate(m.created_at);
    const when = at ?? shift.openedAt ?? shift.closedAt;
    if (amount <= 0 || !when) continue;
    const original = clean(m.comment);
    // Loyverse cash movements carry no id; time and amount identify them.
    const own = clean(m.id);
    const sourceId = nextId(`${shift.externalId}/${own || `${at ? at.toISOString() : "sin-fecha"}/${amount}`}`);
    const emp = clean(m.employee_id) || shift.employeeId || "";
    out.push(
      candidate(
        {
          sourceKind: "turno",
          sourceId,
          day: dayOf(when),
          reference: null,
          party: (emp && clean(employeeName(emp))) || null,
          original,
          amount: amount / 100,
          paymentMethod: "efectivo",
        },
        "Salida de caja sin nota",
        classifyExpense("turno", original),
      ),
    );
  }
  return out;
}

export type PurchaseSource = {
  externalId: string;
  number: string | null;
  date: Date | null;
  status: string | null;
  supplier: string | null;
  supplierNote: string | null;
  note: string | null;
  receivedQty: unknown;
  lines: unknown;
  landedCosts: unknown;
};

const CANCELLED = new Set(["CANCELED", "CANCELLED", "CANCEL", "ANULADA", "ANULADO", "DELETED"]);
const RECEIVED = new Set(["CLOSED", "RECEIVED", "RECIEVED", "COMPLETED", "RECIBIDA", "CERRADA"]);

export function isMiscItem(line: Json): boolean {
  return [line.itemName, line.name].some((n) => /^(productos? |articulos? )?varios?$/.test(normalizeText(n)));
}

/** Stored lines are in monetary units; `amountRaw` keeps Loyverse's cents. */
function lineCents(line: Json): number {
  const raw = boMoney(line.amountRaw);
  if (raw != null) return cents(raw);
  const amount = asNumber(line.amount);
  if (amount != null) return cents(amount);
  return cents((asNumber(line.supplyCost) ?? 0) * (asNumber(line.quantity) ?? 0));
}

function methodIn(text: string): string | null {
  const t = normalizeText(text);
  if (/\b(tran?s?fer\w*|depositad[oa]|deposito|banreservas|cuenta de banco)\b/.test(t)) return "transferencia";
  if (/\btarjeta\b/.test(t)) return "tarjeta";
  if (/\bcheque\b/.test(t)) return "cheque";
  if (/\b(efectivo|caja|cuadres?|contado|menudo)\b/.test(t)) return "efectivo";
  return null;
}

export function purchasePaymentMethod(note: string, supplierNote: string): string {
  const via = /v[ií]a de pagos?\s*:?\s*(.*)/i.exec(supplierNote)?.[1] ?? "";
  return methodIn(note) ?? methodIn(via) ?? "otro";
}

export function purchaseCandidates(po: PurchaseSource, dayOf: (d: Date) => string): ExpenseCandidate[] {
  const status = upper(po.status);
  if (!po.date || CANCELLED.has(status)) return [];
  const full = RECEIVED.has(status);
  const partial =
    !full && (/PARTIAL|PARCIAL/.test(status) || ((asNumber(po.receivedQty) ?? 0) > 0 && !status.includes("DRAFT")));
  if (!full && !partial) return [];

  const note = clean(po.note);
  const noteText = normalizeText(note);
  const noteRule = [PAYROLL, STAFF].find((r) => r.re.test(noteText));
  const day = dayOf(po.date);
  const reference = clean(po.number) || po.externalId;
  const party = clean(po.supplier) || null;
  const out: ExpenseCandidate[] = [];
  const nextId = idMaker();

  const classify = (text: string) => {
    if (TEST.test(noteText)) return classifyExpense("orden_compra", note);
    const own = classifyExpense("orden_compra", text);
    return noteRule && own.reason !== PAYROLL.reason && own.reason !== STAFF.reason ? hit(noteRule, false) : own;
  };
  const push = (kind: string, row: Json, original: string, amount: number, fallback: string) => {
    if (amount <= 0) return;
    const id = clean(row.id) || `${normalizeText(row.name)}/${amount}`;
    out.push(
      candidate(
        {
          sourceKind: "orden_compra",
          sourceId: nextId(`${po.externalId}/${kind}/${id}`),
          day,
          reference,
          party,
          original,
          amount: amount / 100,
          paymentMethod: purchasePaymentMethod(
            /\bpago\b/i.test(original) ? `${original} ${note}` : note,
            po.supplierNote ?? "",
          ),
        },
        fallback,
        classify(original),
      ),
    );
  };

  for (const line of list(po.lines)) {
    if (!isMiscItem(line) || CANCELLED.has(upper(line.status))) continue;
    let amount = lineCents(line);
    if (partial && !RECEIVED.has(upper(line.status))) {
      const q = asNumber(line.quantity) ?? 0;
      const r = asNumber(line.received) ?? 0;
      amount = q > 0 ? Math.round((amount * Math.min(Math.max(r, 0), q)) / q) : 0;
    }
    const own = clean(line.comment ?? line.note ?? line.description) || clean(line.variantName);
    push("linea", line, own || note, amount, "Varios");
  }
  // Loyverse keeps free-text purchases as additional (landed) costs.
  for (const cost of list(po.landedCosts)) {
    const s = upper(cost.status);
    if (CANCELLED.has(s) || (partial && !RECEIVED.has(s))) continue;
    push("costo", cost, clean(cost.name), lineCents(cost), "Costo adicional");
  }
  return out;
}

// ------------------------------------------------------------ duplicates

export type KnownExpense = { day: string; amount: number; concept: string; recurring: boolean };

const DAY_MS = 86_400_000;
const dayNum = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY_MS);

/** Unchecks suggestions that look like an expense already recorded by hand. */
export function flagPossibleDuplicates(rows: ExpenseCandidate[], known: KnownExpense[]): ExpenseCandidate[] {
  const byAmount = new Map<number, KnownExpense[]>();
  for (const k of known) {
    const c = cents(k.amount);
    byAmount.set(c, [...(byAmount.get(c) ?? []), k]);
  }
  return rows.map((r) => {
    if (!r.suggested) return r;
    const match = byAmount
      .get(cents(r.amount))
      ?.find((k) => Math.abs(dayNum(k.day) - dayNum(r.day)) <= (k.recurring ? 10 : 3));
    if (!match) return r;
    const what = match.recurring ? "gasto recurrente" : "gasto";
    return { ...r, suggested: false, possibleDuplicate: true, reason: `Posible duplicado del ${what} «${match.concept}»` };
  });
}

// ------------------------------------------------------------ ranges

export function isDay(v: unknown): v is string {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function rangeError(from: unknown, to: unknown): string | null {
  if (!isDay(from) || !isDay(to)) return "Indica un rango de fechas válido.";
  if (from > to) return "La fecha inicial debe ser anterior a la final.";
  if (dayNum(to) - dayNum(from) + 1 > MAX_RANGE_DAYS) return "Elige un rango de dos años como máximo.";
  return null;
}

export function addDays(day: string, n: number): string {
  return new Date((dayNum(day) + n) * DAY_MS).toISOString().slice(0, 10);
}
