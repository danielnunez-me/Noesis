import { expenseExtractionHandlers } from "@/modules/datos/expense-extraction-store";

/** Extraer gastos: preview and import from Postgres mirrors. Never calls Loyverse. */
export const dynamic = "force-dynamic";

const handlers = expenseExtractionHandlers();

export const GET = handlers.GET;
export const POST = handlers.POST;
