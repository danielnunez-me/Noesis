import { tool } from "ai";
import { z } from "zod";

/**
 * Tenant-scoped AI tools (placeholders).
 * Until mirrors are synced, tools report "not connected" / empty data.
 * Never call Loyverse from these tools in the hot path.
 */
export function createTenantTools(tenantId: string | null) {
  const scoped = Boolean(tenantId);

  return {
    query_sales: tool({
      description:
        "Consulta ventas del negocio (mirror local). Requiere POS sincronizado.",
      inputSchema: z.object({
        from: z.string().optional().describe("ISO date start"),
        to: z.string().optional().describe("ISO date end"),
      }),
      execute: async () => {
        if (!scoped) {
          return {
            status: "not_connected" as const,
            message:
              "Sin contexto de tenant. Inicia sesión y conecta Loyverse.",
          };
        }
        return {
          status: "not_connected" as const,
          message:
            "Aún no hay datos de ventas sincronizados. Conecta Loyverse e inicia el sync.",
          tenantId,
        };
      },
    }),

    query_inventory: tool({
      description: "Consulta inventario (mirror local por tienda/variante).",
      inputSchema: z.object({
        sku: z.string().optional(),
        storeId: z.string().optional(),
      }),
      execute: async () => ({
        status: "not_connected" as const,
        message:
          "Inventario no disponible hasta completar el sync de Loyverse.",
        tenantId,
      }),
    }),

    sync_status: tool({
      description: "Estado de sincronización POS del tenant actual.",
      inputSchema: z.object({}),
      execute: async () => ({
        status: "not_connected" as const,
        message: "Ninguna conexión POS activa todavía.",
        tenantId,
      }),
    }),
  };
}
