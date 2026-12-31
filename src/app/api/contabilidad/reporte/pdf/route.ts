import { accountingHandler, jsonError } from "@/modules/accounting/access";
import { generateAccountingReport } from "@/modules/accounting/load";
import { renderAccountingPdf } from "@/modules/accounting/pdf";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Figures are recomputed server-side; the client only sends the config. */
export const POST = accountingHandler(async ({ tenantId, config, body }) => {
  const report = await generateAccountingReport(tenantId, config);
  if (typeof body.fingerprint === "string" && body.fingerprint !== report.fingerprint) {
    return jsonError(
      "Los datos cambiaron desde la vista previa. Revisa el reporte actualizado y exporta de nuevo.",
      409,
      { report },
    );
  }
  const pdf = await renderAccountingPdf(report);
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="contabilidad_${config.from}_${config.to}.pdf"`,
      "Cache-Control": "no-store",
    },
  });
});
