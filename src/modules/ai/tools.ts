import { tool } from "ai";
import { and, desc, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import {
  manualEntries,
  mirroredCategories,
  mirroredCustomers,
  mirroredEmployees,
  mirroredInventoryLevels,
  mirroredItems,
  mirroredReceipts,
  mirroredSuppliers,
  mirroredVariants,
  posConnections,
  syncCursors,
  syncRuns,
} from "@/lib/db/schema";

function likeNeedle(q: string) {
  return `%${q.trim().toLowerCase()}%`;
}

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
        "Consulta inventario desde el mirror local (Postgres) con nombre de producto/SKU. No llama a Loyverse.",
      inputSchema: z.object({
        sku: z.string().optional().describe("Filtro por nombre, SKU o barcode"),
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
          const lim = limit ?? 30;
          const needle = sku?.trim() ? likeNeedle(sku) : null;

          const rows = await db
            .select({
              itemName: mirroredItems.name,
              itemExternalId: mirroredItems.externalId,
              variantExternalId: mirroredVariants.externalId,
              sku: mirroredVariants.sku,
              barcode: mirroredVariants.barcode,
              price: mirroredVariants.price,
              storeExternalId: mirroredInventoryLevels.storeExternalId,
              inStock: mirroredInventoryLevels.inStock,
              updatedAtExternal: mirroredInventoryLevels.updatedAtExternal,
            })
            .from(mirroredInventoryLevels)
            .innerJoin(
              mirroredVariants,
              and(
                eq(mirroredVariants.tenantId, tenantId),
                eq(
                  mirroredVariants.externalId,
                  mirroredInventoryLevels.variantExternalId,
                ),
              ),
            )
            .leftJoin(
              mirroredItems,
              and(
                eq(mirroredItems.tenantId, tenantId),
                eq(mirroredItems.externalId, mirroredVariants.itemExternalId),
              ),
            )
            .where(
              and(
                eq(mirroredInventoryLevels.tenantId, tenantId),
                storeId
                  ? eq(mirroredInventoryLevels.storeExternalId, storeId)
                  : undefined,
                needle
                  ? sql`(
                      lower(coalesce(${mirroredItems.name}, '')) like ${needle}
                      or lower(coalesce(${mirroredVariants.sku}, '')) like ${needle}
                      or lower(coalesce(${mirroredVariants.barcode}, '')) like ${needle}
                    )`
                  : undefined,
              ),
            )
            .limit(lim);

          if (!rows.length) {
            // Fall back: catalog-only match when inventory rows missing for SKU.
            if (needle) {
              const catalog = await db
                .select({
                  itemName: mirroredItems.name,
                  itemExternalId: mirroredItems.externalId,
                  variantExternalId: mirroredVariants.externalId,
                  sku: mirroredVariants.sku,
                  price: mirroredVariants.price,
                })
                .from(mirroredVariants)
                .leftJoin(
                  mirroredItems,
                  and(
                    eq(mirroredItems.tenantId, tenantId),
                    eq(
                      mirroredItems.externalId,
                      mirroredVariants.itemExternalId,
                    ),
                  ),
                )
                .where(
                  and(
                    eq(mirroredVariants.tenantId, tenantId),
                    sql`(
                      lower(coalesce(${mirroredItems.name}, '')) like ${needle}
                      or lower(coalesce(${mirroredVariants.sku}, '')) like ${needle}
                      or lower(coalesce(${mirroredVariants.barcode}, '')) like ${needle}
                    )`,
                  ),
                )
                .limit(lim);
              if (catalog.length) {
                return {
                  status: "ok" as const,
                  tenantId,
                  source: "postgres_mirror",
                  message:
                    "Productos encontrados en catálogo; sin filas de inventario para el filtro.",
                  levels: catalog,
                };
              }
            }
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
            levels: rows,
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

    query_products: tool({
      description:
        "Consulta catálogo (ítems + variantes + categorías) desde mirrors Postgres. Usa esto para listar o buscar artículos/productos.",
      inputSchema: z.object({
        q: z.string().optional().describe("Filtro por nombre, SKU o barcode"),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ q, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_mirror",
          };
        }
        try {
          const db = getDb();
          const lim = limit ?? 25;
          const needle = q?.trim() ? likeNeedle(q) : null;

          const catalog = await db
            .select({
              itemExternalId: mirroredItems.externalId,
              itemName: mirroredItems.name,
              description: mirroredItems.description,
              categoryExternalId: mirroredItems.categoryExternalId,
              trackStock: mirroredItems.trackStock,
              variantExternalId: mirroredVariants.externalId,
              sku: mirroredVariants.sku,
              barcode: mirroredVariants.barcode,
              price: mirroredVariants.price,
              cost: mirroredVariants.cost,
            })
            .from(mirroredItems)
            .leftJoin(
              mirroredVariants,
              and(
                eq(mirroredVariants.tenantId, tenantId),
                eq(mirroredVariants.itemExternalId, mirroredItems.externalId),
              ),
            )
            .where(
              and(
                eq(mirroredItems.tenantId, tenantId),
                needle
                  ? sql`(
                      lower(coalesce(${mirroredItems.name}, '')) like ${needle}
                      or lower(coalesce(${mirroredVariants.sku}, '')) like ${needle}
                      or lower(coalesce(${mirroredVariants.barcode}, '')) like ${needle}
                    )`
                  : undefined,
              ),
            )
            .limit(lim);

          // Also catch variants whose item join missed (orphan) when searching SKU.
          const orphanVariants =
            needle && catalog.length < lim
              ? await db
                  .select({
                    itemExternalId: mirroredVariants.itemExternalId,
                    variantExternalId: mirroredVariants.externalId,
                    sku: mirroredVariants.sku,
                    barcode: mirroredVariants.barcode,
                    price: mirroredVariants.price,
                  })
                  .from(mirroredVariants)
                  .where(
                    and(
                      eq(mirroredVariants.tenantId, tenantId),
                      sql`(
                        lower(coalesce(${mirroredVariants.sku}, '')) like ${needle}
                        or lower(coalesce(${mirroredVariants.barcode}, '')) like ${needle}
                      )`,
                    ),
                  )
                  .limit(lim)
              : [];

          const categories = await db
            .select({
              externalId: mirroredCategories.externalId,
              name: mirroredCategories.name,
              color: mirroredCategories.color,
            })
            .from(mirroredCategories)
            .where(eq(mirroredCategories.tenantId, tenantId))
            .limit(50);

          const itemCountRow = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(mirroredItems)
            .where(eq(mirroredItems.tenantId, tenantId));

          if (!catalog.length && !orphanVariants.length && !categories.length) {
            return {
              status: "empty" as const,
              message: "Catálogo vacío en mirror. Ejecuta sync primero.",
              tenantId,
              source: "postgres_mirror",
            };
          }

          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_mirror",
            totals: {
              itemsInMirror: itemCountRow[0]?.count ?? 0,
              returned: catalog.length,
            },
            catalog,
            orphanVariants,
            categories,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando productos",
            source: "postgres_mirror",
          };
        }
      },
    }),

    query_customers: tool({
      description: "Consulta clientes desde el mirror Postgres (Loyverse).",
      inputSchema: z.object({
        q: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ q, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_mirror",
          };
        }
        try {
          const db = getDb();
          const conditions = [eq(mirroredCustomers.tenantId, tenantId)];
          if (q?.trim()) {
            const needle = `%${q.trim().toLowerCase()}%`;
            conditions.push(
              sql`(lower(coalesce(${mirroredCustomers.name}, '')) like ${needle} or lower(coalesce(${mirroredCustomers.email}, '')) like ${needle})`,
            );
          }
          const rows = await db
            .select({
              externalId: mirroredCustomers.externalId,
              name: mirroredCustomers.name,
              email: mirroredCustomers.email,
              phoneNumber: mirroredCustomers.phoneNumber,
              totalVisits: mirroredCustomers.totalVisits,
              totalSpent: mirroredCustomers.totalSpent,
            })
            .from(mirroredCustomers)
            .where(and(...conditions))
            .orderBy(desc(mirroredCustomers.totalSpent))
            .limit(limit ?? 25);

          if (!rows.length) {
            return {
              status: "empty" as const,
              message: "Sin clientes en mirror.",
              tenantId,
              source: "postgres_mirror",
            };
          }
          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_mirror",
            customers: rows,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando clientes",
            source: "postgres_mirror",
          };
        }
      },
    }),

    query_employees: tool({
      description: "Consulta empleados desde el mirror Postgres (Loyverse).",
      inputSchema: z.object({
        q: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ q, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_mirror",
          };
        }
        try {
          const db = getDb();
          const conditions = [eq(mirroredEmployees.tenantId, tenantId)];
          if (q?.trim()) {
            const needle = `%${q.trim().toLowerCase()}%`;
            conditions.push(
              sql`(lower(coalesce(${mirroredEmployees.name}, '')) like ${needle} or lower(coalesce(${mirroredEmployees.email}, '')) like ${needle})`,
            );
          }
          const rows = await db
            .select({
              externalId: mirroredEmployees.externalId,
              name: mirroredEmployees.name,
              email: mirroredEmployees.email,
              isOwner: mirroredEmployees.isOwner,
              storeExternalIds: mirroredEmployees.storeExternalIds,
            })
            .from(mirroredEmployees)
            .where(and(...conditions))
            .limit(limit ?? 40);

          if (!rows.length) {
            return {
              status: "empty" as const,
              message: "Sin empleados en mirror.",
              tenantId,
              source: "postgres_mirror",
            };
          }
          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_mirror",
            employees: rows,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando empleados",
            source: "postgres_mirror",
          };
        }
      },
    }),

    query_suppliers: tool({
      description: "Consulta proveedores desde mirrors Postgres.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_mirror",
          };
        }
        try {
          const db = getDb();
          const rows = await db
            .select({
              externalId: mirroredSuppliers.externalId,
              name: mirroredSuppliers.name,
              contact: mirroredSuppliers.contact,
              email: mirroredSuppliers.email,
              phoneNumber: mirroredSuppliers.phoneNumber,
            })
            .from(mirroredSuppliers)
            .where(eq(mirroredSuppliers.tenantId, tenantId))
            .limit(limit ?? 40);
          if (!rows.length) {
            return {
              status: "empty" as const,
              message: "Sin proveedores en mirror.",
              tenantId,
              source: "postgres_mirror",
            };
          }
          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_mirror",
            suppliers: rows,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando proveedores",
            source: "postgres_mirror",
          };
        }
      },
    }),

    query_manual_entries: tool({
      description:
        "Consulta datos manuales del tenant (no Loyverse) desde Postgres.",
      inputSchema: z.object({
        category: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ category, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_manual",
          };
        }
        try {
          const db = getDb();
          const conditions = [eq(manualEntries.tenantId, tenantId)];
          if (category) {
            conditions.push(eq(manualEntries.category, category));
          }
          const rows = await db
            .select({
              id: manualEntries.id,
              category: manualEntries.category,
              title: manualEntries.title,
              body: manualEntries.body,
              updatedAt: manualEntries.updatedAt,
            })
            .from(manualEntries)
            .where(and(...conditions))
            .orderBy(desc(manualEntries.updatedAt))
            .limit(limit ?? 30);
          if (!rows.length) {
            return {
              status: "empty" as const,
              message: "Sin datos manuales.",
              tenantId,
              source: "postgres_manual",
            };
          }
          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_manual",
            entries: rows,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando datos manuales",
            source: "postgres_manual",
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
