/** Loads one tenant's accounting inputs from Postgres and builds the report. */
import { createHash } from "node:crypto";
import { and, asc, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { getDb } from "@/lib/db/client";
import {
  businesses,
  expenses,
  fixedPayroll,
  mirroredBoPurchaseOrders,
  mirroredReceiptLines,
  mirroredReceipts,
  partners,
  payrollRuns,
  recurringExpenses,
  staffExpenses,
  stores,
  tenants,
} from "@/lib/db/schema";
import { generatePayrollPayments } from "@/modules/datos/payroll-payments";
import { occurrencesInRange, ymdFromUnknown } from "@/modules/datos/recurring-occurrences";
import { computeAccounting, toCents, type AccountingInput, type ReceiptInput } from "./compute";
import type { AccountingConfig } from "./config";
import { buildReport, type AccountingReport } from "./report";

type Json = Record<string, unknown>;
const DAY_MS = 86_400_000;
const DEFAULT_TZ = "America/Caracas";
const PLACEHOLDER_NAME = /^negocio local\b/i;

const list = (v: unknown): Json[] =>
  Array.isArray(v) ? v.filter((x): x is Json => Boolean(x) && typeof x === "object") : [];

function safeZone(tz: string | null | undefined): string {
  if (!tz) return DEFAULT_TZ;
  try {
    new Intl.DateTimeFormat("en-CA", { timeZone: tz });
    return tz;
  } catch {
    return DEFAULT_TZ;
  }
}

export function dayInZone(timeZone: string): (d: Date) => string {
  const f = new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" });
  return (d) => f.format(d);
}

export async function loadBusinessProfile(tenantId: string) {
  const db = getDb();
  const [business, tenant, storeRows] = await Promise.all([
    db.query.businesses.findFirst({ where: eq(businesses.tenantId, tenantId) }),
    db.query.tenants.findFirst({ where: eq(tenants.id, tenantId) }),
    db.select({ name: stores.name }).from(stores).where(eq(stores.tenantId, tenantId)).orderBy(asc(stores.name)),
  ]);
  const storeNames = storeRows.map((s) => s.name.trim()).filter(Boolean);
  const own = (business?.name ?? tenant?.name ?? "").trim();
  // Local demo businesses carry a placeholder name; the store name is the real one.
  const useStore = storeNames.length > 0 && (!own || PLACEHOLDER_NAME.test(own));
  const businessName = useStore ? storeNames.join(" · ") : own || "Mi negocio";
  return {
    businessName,
    storeNames: useStore ? [] : storeNames.filter((n) => n !== businessName),
    timeZone: safeZone(business?.timezone),
  };
}

async function loadInputs(tenantId: string, config: AccountingConfig, timeZone: string): Promise<AccountingInput> {
  const db = getDb();
  const inc = config.include;
  const start = new Date(`${config.from}T00:00:00.000Z`);
  const end = new Date(Date.parse(`${config.to}T00:00:00.000Z`) + DAY_MS);
  // Timestamps are widened by a day, then bucketed in the business timezone.
  const wideStart = new Date(start.getTime() - DAY_MS);
  const wideEnd = new Date(end.getTime() + DAY_MS);
  const zoned = dayInZone(timeZone);
  const local = (d: Date | null) => ymdFromUnknown(d) ?? "";
  const none = <T,>(): Promise<T[]> => Promise.resolve([]);
  const wantsPayroll = inc.payroll || inc.staffExpenses;

  const paidDay = sql`coalesce(${payrollRuns.paidAt}, ${payrollRuns.periodEnd})`;

  const [receiptRows, poRows, expenseRows, templates, payRows, staffRows, fixedRows, partnerRows] = await Promise.all([
    inc.sales
      ? db
          .select({
            id: mirroredReceipts.id,
            date: mirroredReceipts.receiptDate,
            type: mirroredReceipts.receiptType,
            total: mirroredReceipts.totalMoney,
            tax: mirroredReceipts.totalTax,
            discount: mirroredReceipts.totalDiscount,
            tip: mirroredReceipts.tip,
            surcharge: mirroredReceipts.surcharge,
            payments: mirroredReceipts.payments,
            lines: sql<unknown>`${mirroredReceipts.raw} -> 'line_items'`,
          })
          .from(mirroredReceipts)
          .where(
            and(
              eq(mirroredReceipts.tenantId, tenantId),
              isNull(mirroredReceipts.cancelledAt),
              gte(mirroredReceipts.receiptDate, wideStart),
              lt(mirroredReceipts.receiptDate, wideEnd),
            ),
          )
          .orderBy(asc(mirroredReceipts.receiptDate), asc(mirroredReceipts.id))
      : none<never>(),
    inc.purchases
      ? db
          .select({
            date: mirroredBoPurchaseOrders.documentDate,
            number: mirroredBoPurchaseOrders.documentNumber,
            externalId: mirroredBoPurchaseOrders.externalId,
            supplier: mirroredBoPurchaseOrders.supplierName,
            status: mirroredBoPurchaseOrders.status,
            total: mirroredBoPurchaseOrders.totalAmount,
            items: mirroredBoPurchaseOrders.amountItems,
            landed: mirroredBoPurchaseOrders.amountLandedCost,
            receivedQty: mirroredBoPurchaseOrders.receivedCurrent,
            orderedQty: mirroredBoPurchaseOrders.receivedTotal,
            lines: mirroredBoPurchaseOrders.lines,
            landedCosts: mirroredBoPurchaseOrders.landedCosts,
            localEdit: sql<boolean>`coalesce((${mirroredBoPurchaseOrders.raw} ->> '__localOnly') = 'true', false)`,
          })
          .from(mirroredBoPurchaseOrders)
          .where(
            and(
              eq(mirroredBoPurchaseOrders.tenantId, tenantId),
              gte(mirroredBoPurchaseOrders.documentDate, wideStart),
              lt(mirroredBoPurchaseOrders.documentDate, wideEnd),
            ),
          )
          .orderBy(asc(mirroredBoPurchaseOrders.documentDate), asc(mirroredBoPurchaseOrders.id))
      : none<never>(),
    inc.expenses
      ? db
          .select()
          .from(expenses)
          .where(
            and(
              eq(expenses.tenantId, tenantId),
              isNull(expenses.deletedAt),
              gte(expenses.expenseDate, start),
              lt(expenses.expenseDate, end),
            ),
          )
          .orderBy(asc(expenses.expenseDate), asc(expenses.id))
      : none<never>(),
    inc.expenses
      ? db
          .select()
          .from(recurringExpenses)
          .where(
            and(
              eq(recurringExpenses.tenantId, tenantId),
              isNull(recurringExpenses.deletedAt),
              eq(recurringExpenses.active, true),
            ),
          )
      : none<never>(),
    wantsPayroll
      ? db
          .select()
          .from(payrollRuns)
          .where(
            and(
              eq(payrollRuns.tenantId, tenantId),
              isNull(payrollRuns.deletedAt),
              sql`${paidDay} >= ${start.toISOString()}::timestamptz`,
              sql`${paidDay} < ${end.toISOString()}::timestamptz`,
            ),
          )
          .orderBy(paidDay, asc(payrollRuns.id))
      : none<never>(),
    inc.staffExpenses
      ? db
          .select()
          .from(staffExpenses)
          .where(and(eq(staffExpenses.tenantId, tenantId), isNull(staffExpenses.deletedAt)))
      : none<never>(),
    inc.payroll
      ? db
          .select({ id: fixedPayroll.id })
          .from(fixedPayroll)
          .where(and(eq(fixedPayroll.tenantId, tenantId), isNull(fixedPayroll.deletedAt)))
      : none<never>(),
    inc.partners
      ? db
          .select()
          .from(partners)
          .where(and(eq(partners.tenantId, tenantId), isNull(partners.deletedAt)))
          .orderBy(asc(partners.fullName), asc(partners.id))
      : none<never>(),
  ]);

  let firstReceiptDay: string | null = null;
  if (inc.sales) {
    const [oldest] = await db
      .select({ date: mirroredReceipts.receiptDate })
      .from(mirroredReceipts)
      .where(and(eq(mirroredReceipts.tenantId, tenantId), isNull(mirroredReceipts.cancelledAt)))
      .orderBy(asc(mirroredReceipts.receiptDate))
      .limit(1);
    if (oldest?.date) firstReceiptDay = zoned(oldest.date);
  }

  // Fall back to the line table for receipts stored without raw lines.
  const missing = receiptRows.filter((r) => !list(r.lines).length).map((r) => r.id);
  const fallback = new Map<string, Json[]>();
  for (let i = 0; i < missing.length; i += 1000) {
    const rows = await db
      .select()
      .from(mirroredReceiptLines)
      .where(
        and(
          eq(mirroredReceiptLines.tenantId, tenantId),
          inArray(mirroredReceiptLines.receiptId, missing.slice(i, i + 1000)),
        ),
      );
    for (const l of rows) {
      const arr = fallback.get(l.receiptId) ?? [];
      arr.push({ item_name: l.name, item_id: l.externalItemId, quantity: l.quantity, ...(l.raw ?? {}) });
      fallback.set(l.receiptId, arr);
    }
  }

  const receipts: ReceiptInput[] = receiptRows.map((r) => ({
    day: zoned(r.date!),
    type: r.type,
    cancelled: false,
    total: r.total,
    tax: r.tax,
    discount: r.discount,
    tip: r.tip,
    surcharge: r.surcharge,
    payments: list(r.payments),
    lines: fallback.get(r.id) ?? list(r.lines),
  }));

  const occupied = new Set(expenseRows.filter((e) => e.recurringId).map((e) => `${e.recurringId}|${local(e.expenseDate)}`));
  let projectedCount = 0, projectedCents = 0;
  for (const t of templates) {
    for (const day of occurrencesInRange(t, config.from, config.to)) {
      if (occupied.has(`${t.id}|${day}`)) continue;
      projectedCount += 1;
      projectedCents += toCents(t.amount);
    }
  }

  const staffById = new Map(staffRows.map((s) => [s.id, s]));
  const fixedIds = new Set(fixedRows.map((f) => f.id));
  const generatedStaff = new Set(payRows.filter((r) => r.sourceKind === "gastos_personal").map((r) => r.sourceId));
  let pendingCount = 0, pendingCents = 0;
  for (const s of staffRows) {
    const day = local(s.expenseDate);
    if (s.frequency !== "unico" || s.status !== "pendiente") continue;
    if (day < config.from || day > config.to || generatedStaff.has(s.id)) continue;
    pendingCount += 1;
    pendingCents += toCents(s.amount);
  }

  return {
    firstReceiptDay,
    receipts,
    purchases: poRows.map((p) => ({
      day: zoned(p.date!),
      number: p.number ?? p.externalId,
      supplier: (p.supplier ?? "").trim(),
      status: p.status,
      total: p.total,
      items: p.items,
      landed: p.landed,
      receivedQty: p.receivedQty,
      orderedQty: p.orderedQty,
      lines: list(p.lines),
      landedCosts: list(p.landedCosts),
      localEdit: Boolean(p.localEdit),
    })),
    expenses: expenseRows.map((e) => ({
      day: local(e.expenseDate),
      category: e.category,
      concept: e.concept,
      amount: e.amount,
      status: e.status,
      deleted: e.deletedAt != null,
      sourceKind: e.sourceKind,
    })),
    payroll: payRows.map((r) => {
      const staff = r.sourceKind === "gastos_personal" && r.sourceId ? staffById.get(r.sourceId) : undefined;
      const sourceDeleted =
        r.sourceKind === "gastos_personal"
          ? !staff
          : r.sourceKind === "nomina_fija"
            ? !fixedIds.has(r.sourceId ?? "")
            : false;
      return {
        day: local(r.paidAt ?? r.periodEnd),
        employeeId: r.employeeExternalId,
        employeeName: r.employeeName,
        base: r.baseSalary,
        overtime: r.overtimePay,
        commissions: r.commissions,
        bonuses: r.bonuses,
        deductions: r.deductions,
        net: r.netTotal,
        status: r.status,
        sourceKind: r.sourceKind,
        concept: r.concept,
        staffCategory: staff?.category ?? null,
        sourceDeleted,
        deleted: r.deletedAt != null,
      };
    }),
    partners: partnerRows.map((p) => ({
      name: p.fullName,
      percent: p.ownershipPercent,
      status: p.status,
      joinedDay: ymdFromUnknown(p.joinedAt),
      deleted: p.deletedAt != null,
    })),
    pendingStaff: { count: pendingCount, amount: pendingCents / 100 },
    projectedExpenses: { count: projectedCount, amount: projectedCents / 100 },
  };
}

export async function generateAccountingReport(tenantId: string, config: AccountingConfig): Promise<AccountingReport> {
  // Materialize due Nómina Fija / Gastos de Personal payments first.
  if (config.include.payroll || config.include.staffExpenses) {
    await generatePayrollPayments(tenantId);
  }
  const profile = await loadBusinessProfile(tenantId);
  const input = await loadInputs(tenantId, config, profile.timeZone);
  const result = computeAccounting(input, config);
  const fingerprint = createHash("sha256")
    .update(JSON.stringify([tenantId, config, result]))
    .digest("hex")
    .slice(0, 32);
  return buildReport({ ...profile, config, result, generatedAt: new Date(), fingerprint });
}
