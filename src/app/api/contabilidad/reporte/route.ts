import { NextResponse } from "next/server";
import { accountingHandler } from "@/modules/accounting/access";
import { generateAccountingReport } from "@/modules/accounting/load";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export const POST = accountingHandler(async ({ tenantId, config }) => {
  const report = await generateAccountingReport(tenantId, config);
  return NextResponse.json({ report }, { headers: { "Cache-Control": "no-store" } });
});
