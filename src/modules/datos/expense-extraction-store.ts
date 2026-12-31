/**
 * «Extraer gastos»: reads shift and purchase order mirrors from Postgres and
 * inserts the chosen rows into the Solo Local expenses table. Never calls Loyverse.
 */
import { randomUUID } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, sql } from "drizzle-orm";
import { getAppSession, type AppSession } from "@/lib/auth/session";
import { getDb } from "@/lib/db/client";
import {
  expenseExtractionSkips as skips,
  expenses,
  mirroredBoPurchaseOrders as pos,
  mirroredEmployees,
  mirroredShifts as shifts,
  recurringExpenses,
} from "@/lib/db/schema";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import { dayInZone, loadBusinessProfile } from "@/modules/accounting/load";
import { canManageExpenses, isExpenseCategory } from "./expense-categories";
import {
  MAX_CONCEPT_LENGTH,
  MAX_IMPORT_ITEMS,
  addDays,
  flagPossibleDuplicates,
  purchaseCandidates,
  rangeError,
  shiftCandidates,
  type ExpenseCandidate,
  type KnownExpense,
} from "./expense-extraction";
import { applyLearnedSkips, planLearning, type LearnedSkip } from "./expense-skips";
import { occurrencesInRange, ymdFromUnknown } from "./recurring-occurrences";

export type ExtractionPreview = {
  from: string;
  to: string;
  candidates: ExpenseCandidate[];
  /** Sources in range that were imported before. */
  imported: number;
  /** How many of those were deleted afterwards. */
  importedDeleted: number;
};

export type ImportResult = {
  created: number;
  skipped: number;
  missing: number;
  from: string | null;
  to: string | null;
  /** New kinds of skipped notes remembered. */
  learned: number;
  /** Remembered skips undone by importing a similar note. */
  forgotten: number;
};

class InputError extends Error {
  constructor(message: string, readonly status = 400) {
    super(message);
  }
}

const midnight = (day: string) => new Date(`${day}T00:00:00.000Z`);
const noon = (day: string) => new Date(`${day}T12:00:00.000Z`);

async function loadCandidates(tenantId: string, from: string, to: string) {
  const db = getDb();
  // Widen by a day, then keep the days that fall in range in the business timezone.
  const start = midnight(addDays(from, -1));
  const end = midnight(addDays(to, 2));

  const [profile, shiftRows, poRows, employees, importedRows] = await Promise.all([
    loadBusinessProfile(tenantId),
    db
      .select({
        externalId: shifts.externalId,
        openedAt: shifts.openedAt,
        closedAt: shifts.closedAt,
        employeeId: sql<string | null>`coalesce(${shifts.openedByEmployeeExternalId}, ${shifts.employeeExternalId})`,
        cashMovements: shifts.cashMovements,
      })
      .from(shifts)
      .where(
        and(
          eq(shifts.tenantId, tenantId),
          sql`${shifts.cashMovements} @> '[{"type":"PAY_OUT"}]'::jsonb`,
          sql`coalesce(${shifts.openedAt}, ${shifts.closedAt}) < ${end.toISOString()}::timestamptz`,
          sql`coalesce(${shifts.closedAt}, ${shifts.openedAt}) >= ${start.toISOString()}::timestamptz`,
        ),
      ),
    db
      .select({
        externalId: pos.externalId,
        number: pos.documentNumber,
        date: pos.documentDate,
        status: pos.status,
        supplier: pos.supplierName,
        supplierNote: sql<string | null>`${pos.raw} -> 'supplier' ->> 'comment'`,
        note: pos.note,
        receivedQty: pos.receivedCurrent,
        lines: pos.lines,
        landedCosts: pos.landedCosts,
      })
      .from(pos)
      .where(and(eq(pos.tenantId, tenantId), gte(pos.documentDate, start), lt(pos.documentDate, end))),
    db
      .select({ id: mirroredEmployees.externalId, name: mirroredEmployees.name })
      .from(mirroredEmployees)
      .where(eq(mirroredEmployees.tenantId, tenantId)),
    db
      .select({ kind: expenses.sourceKind, id: expenses.sourceId, deletedAt: expenses.deletedAt })
      .from(expenses)
      .where(and(eq(expenses.tenantId, tenantId), isNotNull(expenses.sourceId))),
  ]);

  const dayOf = dayInZone(profile.timeZone);
  const names = new Map(employees.map((e) => [e.id, e.name ?? ""]));
  const imported = new Map(importedRows.map((r) => [`${r.kind}:${r.id}`, r.deletedAt != null]));
  const all = [
    ...shiftRows.flatMap((s) => shiftCandidates(s, dayOf, (id) => names.get(id))),
    ...poRows.flatMap((p) => purchaseCandidates(p, dayOf)),
  ]
    .filter((c) => c.day >= from && c.day <= to)
    .sort((a, b) => b.day.localeCompare(a.day) || a.key.localeCompare(b.key));
  return { all, imported };
}

async function loadKnown(tenantId: string, from: string, to: string): Promise<KnownExpense[]> {
  const db = getDb();
  const lo = addDays(from, -10);
  const hi = addDays(to, 10);
  const [manual, templates] = await Promise.all([
    db
      .select({ date: expenses.expenseDate, amount: expenses.amount, concept: expenses.concept, status: expenses.status, recurringId: expenses.recurringId })
      .from(expenses)
      .where(
        and(
          eq(expenses.tenantId, tenantId),
          isNull(expenses.deletedAt),
          isNull(expenses.sourceId),
          gte(expenses.expenseDate, midnight(lo)),
          lt(expenses.expenseDate, midnight(addDays(hi, 1))),
        ),
      ),
    db
      .select()
      .from(recurringExpenses)
      .where(and(eq(recurringExpenses.tenantId, tenantId), isNull(recurringExpenses.deletedAt), eq(recurringExpenses.active, true))),
  ]);
  const known: KnownExpense[] = [];
  const done = new Set<string>();
  for (const m of manual) {
    const day = ymdFromUnknown(m.date);
    if (!day) continue;
    if (m.recurringId) done.add(`${m.recurringId}|${day}`);
    if (m.status === "anulado") continue;
    known.push({ day, amount: Number(m.amount), concept: m.concept, recurring: Boolean(m.recurringId) });
  }
  for (const t of templates) {
    for (const day of occurrencesInRange(t, lo, hi)) {
      if (!done.has(`${t.id}|${day}`)) known.push({ day, amount: Number(t.amount), concept: t.concept, recurring: true });
    }
  }
  return known;
}

function checkRange(from: unknown, to: unknown): { from: string; to: string } {
  const error = rangeError(from, to);
  if (error) throw new InputError(error);
  return { from: from as string, to: to as string };
}

type Db = Pick<ReturnType<typeof getDb>, "select">;

function loadSkips(db: Db, tenantId: string): Promise<LearnedSkip[]> {
  return db
    .select({ id: skips.id, note: skips.note })
    .from(skips)
    .where(eq(skips.tenantId, tenantId))
    .orderBy(desc(skips.createdAt), skips.id);
}

export async function previewExtraction(tenantId: string, fromRaw: unknown, toRaw: unknown): Promise<ExtractionPreview> {
  const { from, to } = checkRange(fromRaw, toRaw);
  const [{ all, imported }, known, learned] = await Promise.all([
    loadCandidates(tenantId, from, to),
    loadKnown(tenantId, from, to),
    loadSkips(getDb(), tenantId),
  ]);
  const done = all.filter((c) => imported.has(c.key));
  return {
    from,
    to,
    candidates: flagPossibleDuplicates(
      applyLearnedSkips(all.filter((c) => !imported.has(c.key)), learned),
      known,
    ),
    imported: done.length,
    importedDeleted: done.filter((c) => imported.get(c.key)).length,
  };
}

function describe(c: ExpenseCandidate) {
  const origin =
    c.sourceKind === "turno"
      ? `Salida de caja de un turno${c.party ? ` · Cajero: ${c.party}` : ""}`
      : `Orden de compra ${c.reference}`;
  return {
    description: origin,
    payee: c.sourceKind === "orden_compra" ? c.party : null,
    receiptNumber: c.reference,
    notes: c.original ? `Nota original: ${c.original}` : null,
  };
}

/**
 * Inserts the chosen sources and learns from the suggestions left out.
 * Only keys, concept and category come from the client.
 */
export async function importExtraction(tenantId: string, userId: string | null, body: Record<string, unknown>): Promise<ImportResult> {
  const { from, to } = checkRange(body.from, body.to);
  const items = body.items;
  const left = body.skipped ?? [];
  if (!Array.isArray(items)) throw new InputError("Selección inválida.");
  if (!Array.isArray(left) || left.some((k) => typeof k !== "string" || !k)) throw new InputError("Selección inválida.");
  if (!items.length && !left.length) throw new InputError("Selecciona al menos un gasto.");
  if (items.length > MAX_IMPORT_ITEMS) throw new InputError(`Agrega como máximo ${MAX_IMPORT_ITEMS} gastos a la vez.`);
  if (left.length > MAX_IMPORT_ITEMS) throw new InputError(`Omite como máximo ${MAX_IMPORT_ITEMS} gastos a la vez.`);

  const chosen = new Map<string, { concept: string; category: string }>();
  for (const raw of items as (Record<string, unknown> | null)[]) {
    const key = typeof raw?.key === "string" ? raw.key : "";
    const concept = typeof raw?.concept === "string" ? raw.concept.trim() : "";
    if (!key) throw new InputError("Selección inválida.");
    if (!concept) throw new InputError("Cada gasto seleccionado necesita un concepto.");
    if (concept.length > MAX_CONCEPT_LENGTH) throw new InputError(`El concepto admite hasta ${MAX_CONCEPT_LENGTH} caracteres.`);
    if (!isExpenseCategory(raw?.category)) throw new InputError("Categoría inválida.");
    chosen.set(key, { concept, category: raw.category });
  }

  const [{ all, imported }, known] = await Promise.all([
    loadCandidates(tenantId, from, to),
    left.length ? loadKnown(tenantId, from, to) : [],
  ]);
  const byKey = new Map(all.map((c) => [c.key, c]));
  const leftOut = flagPossibleDuplicates(
    [...new Set(left as string[])]
      .filter((k) => !chosen.has(k) && !imported.has(k))
      .flatMap((k) => byKey.get(k) ?? []),
    known,
  );
  const now = new Date();
  const rows: (typeof expenses.$inferInsert)[] = [];
  let skipped = 0;
  let missing = 0;
  for (const [key, edit] of chosen) {
    const c = byKey.get(key);
    if (imported.has(key)) skipped += 1;
    else if (!c) missing += 1;
    else {
      rows.push({
        id: randomUUID(),
        tenantId,
        createdByUserId: userId,
        expenseDate: noon(c.day),
        category: edit.category,
        concept: edit.concept,
        amount: c.amount.toFixed(2),
        paymentMethod: c.paymentMethod,
        status: "pagado",
        ...describe(c),
        sourceKind: c.sourceKind,
        sourceId: c.sourceId,
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  const { inserted, learned, forgotten } = await getDb().transaction(async (tx) => {
    // One import per tenant at a time, so learning sees a consistent state.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`expense-extraction:${tenantId}`}))`);
    const inserted = rows.length
      ? await tx
          .insert(expenses)
          .values(rows)
          // The unique index settles concurrent imports of the same source.
          .onConflictDoNothing()
          .returning({ day: expenses.expenseDate, kind: expenses.sourceKind, sourceId: expenses.sourceId })
      : [];
    const accepted = inserted.map((r) => byKey.get(`${r.kind}:${r.sourceId}`)!.original);
    if (!accepted.length && !leftOut.length) return { inserted, learned: 0, forgotten: 0 };

    let pending = leftOut;
    if (pending.length) {
      // Another import may have taken some of these while this one waited.
      const taken = await tx
        .select({ kind: expenses.sourceKind, id: expenses.sourceId })
        .from(expenses)
        .where(and(eq(expenses.tenantId, tenantId), inArray(expenses.sourceId, pending.map((c) => c.sourceId))));
      const keys = new Set(taken.map((t) => `${t.kind}:${t.id}`));
      pending = pending.filter((c) => !keys.has(c.key));
    }

    const plan = planLearning(await loadSkips(tx, tenantId), accepted, pending);
    if (plan.forget.length) {
      await tx.delete(skips).where(and(eq(skips.tenantId, tenantId), inArray(skips.id, plan.forget)));
    }
    const added = plan.learn.length
      ? await tx
          .insert(skips)
          .values(
            plan.learn.map(({ signature, candidate: c }) => ({
              id: randomUUID(),
              tenantId,
              createdByUserId: userId,
              signature,
              note: c.original,
              sourceKind: c.sourceKind,
              sourceId: c.sourceId,
              createdAt: now,
            })),
          )
          .onConflictDoNothing()
          .returning({ id: skips.id })
      : [];
    return { inserted, learned: added.length, forgotten: plan.forget.length };
  });
  const days = inserted.map((r) => ymdFromUnknown(r.day)!).sort();
  return {
    created: inserted.length,
    skipped: skipped + rows.length - inserted.length,
    missing,
    from: days[0] ?? null,
    to: days[days.length - 1] ?? null,
    learned,
    forgotten,
  };
}

// ------------------------------------------------------------ HTTP

type Session = Pick<AppSession, "userId" | "tenantId" | "permissions">;

const json = (body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export function expenseExtractionHandlers(
  loadSession: () => Promise<Session | null> = getAppSession,
  store = { preview: previewExtraction, save: importExtraction },
) {
  const handle =
    (run: (req: NextRequest, tenantId: string, userId: string) => Promise<unknown>) =>
    async (req: NextRequest) => {
      const session = await loadSession();
      if (!session) return json({ error: "No autenticado" }, 401);
      if (!canManageExpenses(session)) return json({ error: "Sin permiso" }, 403);
      try {
        return json(await run(req, resolveDataTenantId(session.tenantId), session.userId));
      } catch (err) {
        if (err instanceof InputError) return json({ error: err.message }, err.status);
        console.error("[gastos:extraer]", err);
        return json({ error: "No se pudieron procesar los gastos. Inténtalo de nuevo." }, 500);
      }
    };
  return {
    GET: handle((req, tenantId) =>
      store.preview(tenantId, req.nextUrl.searchParams.get("from"), req.nextUrl.searchParams.get("to")),
    ),
    POST: handle(async (req, tenantId, userId) => {
      const body = (await req.json().catch(() => null)) as unknown;
      if (!body || typeof body !== "object" || Array.isArray(body)) throw new InputError("JSON inválido");
      return store.save(tenantId, userId, body as Record<string, unknown>);
    }),
  };
}
