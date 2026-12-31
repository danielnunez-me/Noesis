/**
 * Native Contabilidad functions. Each one runs in code against Postgres and
 * never calls the AI agent. To add a function, register it here and create
 * its page under src/app/(app)/modulos/contabilidad/<slug>/.
 */
export type AccountingFunctionIcon = "calculator";

export type AccountingFunction = {
  slug: string;
  name: string;
  description: string;
  icon: AccountingFunctionIcon;
  /** Short guidance the chat can use to explain the function. */
  help: string;
};

export const ACCOUNTING_BASE_PATH = "/modulos/contabilidad";

export const ACCOUNTING_FUNCTIONS: AccountingFunction[] = [
  {
    slug: "generar",
    name: "Generar Contabilidad",
    description:
      "Estado de resultados de un período: ingresos, costos, gastos, nómina, utilidad y reparto entre socios. Exportable a PDF.",
    icon: "calculator",
    help: "Generar Contabilidad (/modulos/contabilidad/generar): elige fecha de inicio y fin, marca los datos a incluir (ventas, compras, gastos, nómina, gastos de personal, reparto entre socios) y pulsa Generar. El botón Exportar a PDF descarga el reporte. Reglas: solo cuenta gastos y pagos de nómina pagados y compras recibidas; excluye registros eliminados, recibos cancelados y resta reembolsos e impuestos. Ventas netas menos costo da la utilidad bruta; menos gastos, nómina y gastos de personal da la utilidad neta. El costo se toma una sola vez. Por defecto es el costo de lo vendido según los recibos, y las compras se muestran solo como información. En Base del costo se puede elegir como alternativa Compras del período; si no se incluyen ventas, el costo son las compras. Los gastos de personal se cuentan aparte de la nómina. El reparto entre socios aplica su porcentaje a la utilidad neta positiva.",
  },
];

export function accountingFunctionHref(fn: AccountingFunction): string {
  return `${ACCOUNTING_BASE_PATH}/${fn.slug}`;
}

export function accountingChatGuidance(): string {
  return [
    "En el módulo Contabilidad actúas como apoyo: explica cómo usar sus funciones y responde dudas rápidas del negocio con brevedad.",
    "Los cálculos y reportes contables completos los hace el módulo; para un reporte completo remite a Generar Contabilidad en lugar de reconstruirlo.",
    ...ACCOUNTING_FUNCTIONS.map((f) => f.help),
  ].join(" ");
}
