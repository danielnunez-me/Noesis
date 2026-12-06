import { tool } from "ai";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import {
  mirroredInventoryLevels,
  mirroredItems,
  mirroredReceipts,
  posConnections,
  syncCursors,
  syncRuns,
} from "@/lib/db/schema";

/**
 * Tenant-scoped AI tools — read Postgres mirrors only.
 * Never call Loyverse from these tools (quota + latency).
 */
export function createTenantTools(tenantId: string | null) {
  return {
    query_sales: tool({
      description:
        "Consulta ventas del negocio desde el mirror local (Postgres). No llama a Loyverse.",
      inputSchema: z.object({
        from: z.string().optional().describe("ISO date start"),
        to: z.string().optional().describe("ISO date end"),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ from, to, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message:
              "Sin contexto de tenant. Inicia sesión o ejecuta sync PAT local.",
            source: "postgres_mirror",
          };
        }
        try {
          const db = getDb();
          const conditions = [eq(mirroredReceipts.tenantId, tenantId)];
          if (from) {
            const d = new Date(from);
            if (!Number.isNaN(d.getTime())) {
              conditions.push(gte(mirroredReceipts.receiptDate, d));
            }
          }
          if (to) {
            const d = new Date(to);
            if (!Number.isNaN(d.getTime())) {
              conditions.push(lte(mirroredReceipts.receiptDate, d));
            }
          }
          const rows = await db
            .select({
              receiptNumber: mirroredReceipts.receiptNumber,
              storeExternalId: mirroredReceipts.storeExternalId,
              totalMoney: mirroredReceipts.totalMoney,
              receiptDate: mirroredReceipts.receiptDate,
            })
            .from(mirroredReceipts)
            .where(and(...conditions))
            .orderBy(desc(mirroredReceipts.receiptDate))
            .limit(limit ?? 20);

          const sumRow = await db
            .select({
              count: sql<number>`count(*)::int`,
              total: sql<string>`coalesce(sum(${mirroredReceipts.totalMoney}::numeric), 0)::text`,
            })
            .from(mirroredReceipts)
            .where(and(...conditions));

          if (!rows.length) {
            return {
              status: "empty" as const,
              message:
                "No hay recibos en el mirror. Ejecuta sync Loyverse (PAT/OAuth) primero.",
              tenantId,
              source: "postgres_mirror",
            };
          }

          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_mirror",
            summary: {
              receiptCount: sumRow[0]?.count ?? rows.length,
              totalMoney: sumRow[0]?.total ?? "0",
            },
            receipts: rows,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando mirror de ventas",
            source: "postgres_mirror",
          };
        }
      },
    }),

    query_inventory: tool({
      description:
        "Consulta inventario desde el mirror local (Postgres) por tienda/variante. No llama a Loyverse.",
      inputSchema: z.object({
        sku: z.string().optional(),
        storeId: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ sku, storeId, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_mirror",
          };
        }
        try {
          const db = getDb();
          const conditions = [
            eq(mirroredInventoryLevels.tenantId, tenantId),
          ];
          if (storeId) {
            conditions.push(
              eq(mirroredInventoryLevels.storeExternalId, storeId),
            );
          }

          const levels = await db
            .select({
              variantExternalId: mirroredInventoryLevels.variantExternalId,
              storeExternalId: mirroredInventoryLevels.storeExternalId,
              inStock: mirroredInventoryLevels.inStock,
              updatedAtExternal: mirroredInventoryLevels.updatedAtExternal,
            })
            .from(mirroredInventoryLevels)
            .where(and(...conditions))
            .limit(limit ?? 30);

          const items = sku
            ? await db
                .select({
                  externalId: mirroredItems.externalId,
                  name: mirroredItems.name,
                })
                .from(mirroredItems)
                .where(
                  and(
                    eq(mirroredItems.tenantId, tenantId),
                    sql`lower(coalesce(${mirroredItems.name}, '')) like ${`%${sku.toLowerCase()}%`}`,
                  ),
                )
                .limit(20)
            : [];

          if (!levels.length && !items.length) {
            return {
              status: "empty" as const,
              message:
                "Inventario vacío en mirror. Ejecuta sync Loyverse primero.",
              tenantId,
              source: "postgres_mirror",
            };
          }

          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_mirror",
            levels,
            matchedItems: items,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando mirror de inventario",
            source: "postgres_mirror",
          };
        }
      },
    }),

    sync_status: tool({
      description:
        "Estado de sincronización POS del tenant (cursors + última corrida) desde Postgres.",
      inputSchema: z.object({}),
      execute: async () => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_mirror",
          };
        }
        try {
          const db = getDb();
          const connections = await db
            .select({
              id: posConnections.id,
              status: posConnections.status,
              lastSyncAt: posConnections.lastSyncAt,
              lastError: posConnections.lastError,
              merchantExternalId: posConnections.merchantExternalId,
            })
            .from(posConnections)
            .where(eq(posConnections.tenantId, tenantId));

          const cursors = await db
            .select({
              resource: syncCursors.resource,
              watermarkAt: syncCursors.watermarkAt,
              status: syncCursors.status,
              updatedAt: syncCursors.updatedAt,
            })
            .from(syncCursors)
            .where(eq(syncCursors.tenantId, tenantId));

          const lastRun = await db
            .select({
              kind: syncRuns.kind,
              status: syncRuns.status,
              startedAt: syncRuns.startedAt,
              finishedAt: syncRuns.finishedAt,
              stats: syncRuns.stats,
              error: syncRuns.error,
            })
            .from(syncRuns)
            .where(eq(syncRuns.tenantId, tenantId))
            .orderBy(desc(syncRuns.createdAt))
            .limit(1);

          if (!connections.length) {
            return {
              status: "not_connected" as const,
              message: "Ninguna conexión POS en Postgres todavía.",
              tenantId,
              source: "postgres_mirror",
            };
          }

          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_mirror",
            connections,
            cursors,
            lastRun: lastRun[0] ?? null,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error leyendo estado de sync",
            source: "postgres_mirror",
          };
        }
      },
    }),
  };
}
