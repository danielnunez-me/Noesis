import { tool } from "ai";
import {
  and,
  asc,
  desc,
  eq,
  gte,
  inArray,
  isNull,
  lte,
  sql,
} from "drizzle-orm";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import {
  expenses,
  partners,
  payrollRuns,
  fixedPayroll,
  staffExpenses,
  manualEntries,
  mirroredCategories,
  mirroredCustomers,
  mirroredEmployees,
  mirroredInventoryLevels,
  mirroredItems,
  mirroredModifiers,
  mirroredReceipts,
  mirroredSuppliers,
  mirroredTaxes,
  mirroredVariants,
  posConnections,
  stores,
  syncCursors,
  syncRuns,
} from "@/lib/db/schema";
import {
  isRealVariantSet,
  isSoleDefaultVariantSet,
} from "@/modules/sync/loyverse-item-shape";

import {
  FIXED_PAYROLL_FREQUENCIES,
  GENERAL_STAFF_LABEL,
  RECURRING_STATUSES,
  STAFF_EXPENSE_CATEGORIES,
  STAFF_EXPENSE_FREQUENCIES,
  STAFF_EXPENSE_STATUSES,
} from "@/modules/datos/payroll-plan";
import {
  fixedNextPayment,
  staffNextPayment,
} from "@/modules/datos/payroll-plan-store";
import { ymdFromUnknown } from "@/modules/datos/recurring-occurrences";
import { generatePayrollPayments } from "@/modules/datos/payroll-payments";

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
        "Consulta inventario desde el mirror local (Postgres) con nombre de producto/SKU y stock por nombre de tienda. No llama a Loyverse.",
      inputSchema: z.object({
        sku: z.string().optional().describe("Filtro por nombre, SKU o barcode"),
        storeId: z
          .string()
          .optional()
          .describe("Filtro por externalRef de tienda (opcional)"),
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

          const storeRows = await db
            .select({
              externalRef: stores.externalRef,
              name: stores.name,
            })
            .from(stores)
            .where(eq(stores.tenantId, tenantId));
          const storeNameByRef = new Map(
            storeRows
              .filter((s) => s.externalRef)
              .map((s) => [s.externalRef as string, s.name]),
          );

          const rows = await db
            .select({
              itemName: mirroredItems.name,
              itemExternalId: mirroredItems.externalId,
              itemSku: mirroredItems.sku,
              variantName: mirroredVariants.name,
              variantExternalId: mirroredVariants.externalId,
              sku: mirroredVariants.sku,
              barcode: mirroredVariants.barcode,
              price: mirroredVariants.price,
              cost: mirroredVariants.cost,
              option1Value: mirroredVariants.option1Value,
              option2Value: mirroredVariants.option2Value,
              option3Value: mirroredVariants.option3Value,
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
                isNull(mirroredItems.deletedAt),
                isNull(mirroredVariants.deletedAt),
                storeId
                  ? eq(mirroredInventoryLevels.storeExternalId, storeId)
                  : undefined,
                needle
                  ? sql`(
                      lower(coalesce(${mirroredItems.name}, '')) like ${needle}
                      or lower(coalesce(${mirroredItems.sku}, '')) like ${needle}
                      or lower(coalesce(${mirroredVariants.name}, '')) like ${needle}
                      or lower(coalesce(${mirroredVariants.sku}, '')) like ${needle}
                      or lower(coalesce(${mirroredVariants.barcode}, '')) like ${needle}
                    )`
                  : undefined,
              ),
            )
            .limit(lim);

          if (!rows.length) {
            if (needle) {
              const catalog = await db
                .select({
                  itemName: mirroredItems.name,
                  itemExternalId: mirroredItems.externalId,
                  itemSku: mirroredItems.sku,
                  variantName: mirroredVariants.name,
                  variantExternalId: mirroredVariants.externalId,
                  sku: mirroredVariants.sku,
                  price: mirroredVariants.price,
                  cost: mirroredVariants.cost,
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
                    isNull(mirroredItems.deletedAt),
                    isNull(mirroredVariants.deletedAt),
                    sql`(
                      lower(coalesce(${mirroredItems.name}, '')) like ${needle}
                      or lower(coalesce(${mirroredItems.sku}, '')) like ${needle}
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
            levels: rows.map((r) => ({
              itemName: r.itemName,
              itemExternalId: r.itemExternalId,
              sku: r.sku ?? r.itemSku,
              variantName: r.variantName,
              barcode: r.barcode,
              price: r.price,
              cost: r.cost,
              storeName:
                storeNameByRef.get(r.storeExternalId) ?? r.storeExternalId,
              inStock: r.inStock,
              updatedAtExternal: r.updatedAtExternal,
            })),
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
        "Consulta catálogo de productos desde mirrors Postgres: nombre, categoría legible, SKU/precio/costo, impuestos, modificadores e inventario por tienda. Variante única por defecto se muestra en el producto (sin sub-variantes inventadas). No llama a Loyverse.",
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

          const items = await db
            .select({
              externalId: mirroredItems.externalId,
              name: mirroredItems.name,
              description: mirroredItems.description,
              categoryExternalId: mirroredItems.categoryExternalId,
              trackStock: mirroredItems.trackStock,
              sku: mirroredItems.sku,
              barcode: mirroredItems.barcode,
              price: mirroredItems.price,
              cost: mirroredItems.cost,
              taxExternalIds: mirroredItems.taxExternalIds,
              modifierExternalIds: mirroredItems.modifierExternalIds,
            })
            .from(mirroredItems)
            .where(
              and(
                eq(mirroredItems.tenantId, tenantId),
                isNull(mirroredItems.deletedAt),
                needle
                  ? sql`(
                      lower(coalesce(${mirroredItems.name}, '')) like ${needle}
                      or lower(coalesce(${mirroredItems.sku}, '')) like ${needle}
                      or lower(coalesce(${mirroredItems.barcode}, '')) like ${needle}
                    )`
                  : undefined,
              ),
            )
            .orderBy(mirroredItems.name)
            .limit(lim);

          // Also match via variant SKU/barcode when item-level fields miss.
          let extraItemIds: string[] = [];
          if (needle && items.length < lim) {
            const viaVariant = await db
              .select({
                itemExternalId: mirroredVariants.itemExternalId,
              })
              .from(mirroredVariants)
              .where(
                and(
                  eq(mirroredVariants.tenantId, tenantId),
                  isNull(mirroredVariants.deletedAt),
                  sql`(
                    lower(coalesce(${mirroredVariants.sku}, '')) like ${needle}
                    or lower(coalesce(${mirroredVariants.barcode}, '')) like ${needle}
                    or lower(coalesce(${mirroredVariants.name}, '')) like ${needle}
                  )`,
                ),
              )
              .limit(lim);
            const known = new Set(items.map((i) => i.externalId));
            extraItemIds = viaVariant
              .map((v) => v.itemExternalId)
              .filter(
                (id): id is string =>
                  typeof id === "string" && id.length > 0 && !known.has(id),
              );
          }

          const extraItems =
            extraItemIds.length === 0
              ? []
              : await db
                  .select({
                    externalId: mirroredItems.externalId,
                    name: mirroredItems.name,
                    description: mirroredItems.description,
                    categoryExternalId: mirroredItems.categoryExternalId,
                    trackStock: mirroredItems.trackStock,
                    sku: mirroredItems.sku,
                    barcode: mirroredItems.barcode,
                    price: mirroredItems.price,
                    cost: mirroredItems.cost,
                    taxExternalIds: mirroredItems.taxExternalIds,
                    modifierExternalIds: mirroredItems.modifierExternalIds,
                  })
                  .from(mirroredItems)
                  .where(
                    and(
                      eq(mirroredItems.tenantId, tenantId),
                      inArray(mirroredItems.externalId, extraItemIds),
                      isNull(mirroredItems.deletedAt),
                    ),
                  );

          const allItems = [...items, ...extraItems].slice(0, lim);
          const itemIds = allItems.map((i) => i.externalId);
          const categoryIds = Array.from(
            new Set(
              allItems
                .map((i) => i.categoryExternalId)
                .filter((id): id is string => Boolean(id)),
            ),
          );
          const taxIdSet = new Set<string>();
          const modifierIdSet = new Set<string>();
          for (const item of allItems) {
            for (const id of item.taxExternalIds ?? []) taxIdSet.add(id);
            for (const id of item.modifierExternalIds ?? [])
              modifierIdSet.add(id);
          }

          const [
            variants,
            categories,
            storeRows,
            taxRows,
            modifierRows,
            itemCountRow,
          ] = await Promise.all([
            itemIds.length === 0
              ? Promise.resolve([])
              : db
                  .select({
                    externalId: mirroredVariants.externalId,
                    itemExternalId: mirroredVariants.itemExternalId,
                    name: mirroredVariants.name,
                    sku: mirroredVariants.sku,
                    barcode: mirroredVariants.barcode,
                    price: mirroredVariants.price,
                    cost: mirroredVariants.cost,
                    option1Value: mirroredVariants.option1Value,
                    option2Value: mirroredVariants.option2Value,
                    option3Value: mirroredVariants.option3Value,
                  })
                  .from(mirroredVariants)
                  .where(
                    and(
                      eq(mirroredVariants.tenantId, tenantId),
                      inArray(mirroredVariants.itemExternalId, itemIds),
                      isNull(mirroredVariants.deletedAt),
                    ),
                  ),
            categoryIds.length === 0
              ? Promise.resolve([])
              : db
                  .select({
                    externalId: mirroredCategories.externalId,
                    name: mirroredCategories.name,
                  })
                  .from(mirroredCategories)
                  .where(
                    and(
                      eq(mirroredCategories.tenantId, tenantId),
                      inArray(mirroredCategories.externalId, categoryIds),
                      isNull(mirroredCategories.deletedAt),
                    ),
                  ),
            db
              .select({
                externalRef: stores.externalRef,
                name: stores.name,
              })
              .from(stores)
              .where(eq(stores.tenantId, tenantId)),
            taxIdSet.size === 0
              ? Promise.resolve([])
              : db
                  .select({
                    externalId: mirroredTaxes.externalId,
                    name: mirroredTaxes.name,
                    rate: mirroredTaxes.rate,
                  })
                  .from(mirroredTaxes)
                  .where(
                    and(
                      eq(mirroredTaxes.tenantId, tenantId),
                      inArray(mirroredTaxes.externalId, Array.from(taxIdSet)),
                      isNull(mirroredTaxes.deletedAt),
                    ),
                  ),
            modifierIdSet.size === 0
              ? Promise.resolve([])
              : db
                  .select({
                    externalId: mirroredModifiers.externalId,
                    name: mirroredModifiers.name,
                  })
                  .from(mirroredModifiers)
                  .where(
                    and(
                      eq(mirroredModifiers.tenantId, tenantId),
                      inArray(
                        mirroredModifiers.externalId,
                        Array.from(modifierIdSet),
                      ),
                      isNull(mirroredModifiers.deletedAt),
                    ),
                  ),
            db
              .select({ count: sql<number>`count(*)::int` })
              .from(mirroredItems)
              .where(
                and(
                  eq(mirroredItems.tenantId, tenantId),
                  isNull(mirroredItems.deletedAt),
                ),
              ),
          ]);

          const variantIds = variants.map((v) => v.externalId);
          const levels =
            variantIds.length === 0
              ? []
              : await db
                  .select({
                    variantExternalId:
                      mirroredInventoryLevels.variantExternalId,
                    storeExternalId: mirroredInventoryLevels.storeExternalId,
                    inStock: mirroredInventoryLevels.inStock,
                  })
                  .from(mirroredInventoryLevels)
                  .where(
                    and(
                      eq(mirroredInventoryLevels.tenantId, tenantId),
                      inArray(
                        mirroredInventoryLevels.variantExternalId,
                        variantIds,
                      ),
                    ),
                  );

          const categoryNameById = new Map(
            categories.map((c) => [c.externalId, c.name ?? c.externalId]),
          );
          const storeNameByRef = new Map(
            storeRows
              .filter((s) => s.externalRef)
              .map((s) => [s.externalRef as string, s.name]),
          );
          const taxNameById = new Map(
            taxRows.map((t) => [
              t.externalId,
              t.rate != null
                ? `${t.name ?? t.externalId} (${t.rate}%)`
                : (t.name ?? t.externalId),
            ]),
          );
          const modifierNameById = new Map(
            modifierRows.map((m) => [m.externalId, m.name ?? m.externalId]),
          );

          function inventoryFor(variantExternalId: string) {
            return levels
              .filter((l) => l.variantExternalId === variantExternalId)
              .map((l) => ({
                storeName:
                  storeNameByRef.get(l.storeExternalId) ?? l.storeExternalId,
                inStock: l.inStock,
              }));
          }

          const products = allItems.map((item) => {
            const itemVariants = variants.filter(
              (v) => v.itemExternalId === item.externalId,
            );
            const real = isRealVariantSet(itemVariants);
            const soleDefault = isSoleDefaultVariantSet(itemVariants);
            const sole = soleDefault ? itemVariants[0] : null;
            const inventorySource = soleDefault
              ? sole
                ? [sole.externalId]
                : []
              : itemVariants.map((v) => v.externalId);
            const inventoryByStore = inventorySource.flatMap((id) =>
              inventoryFor(id),
            );

            return {
              name: item.name,
              category:
                (item.categoryExternalId &&
                  categoryNameById.get(item.categoryExternalId)) ||
                null,
              sku: item.sku ?? sole?.sku ?? null,
              barcode: item.barcode ?? sole?.barcode ?? null,
              price: item.price ?? sole?.price ?? null,
              cost: item.cost ?? sole?.cost ?? null,
              trackStock: item.trackStock,
              taxes: (item.taxExternalIds ?? [])
                .map((id) => taxNameById.get(id) ?? id)
                .filter(Boolean),
              modifiers: (item.modifierExternalIds ?? [])
                .map((id) => modifierNameById.get(id) ?? id)
                .filter(Boolean),
              inventoryByStore: soleDefault || !real ? inventoryByStore : [],
              variants: real
                ? itemVariants.map((v) => ({
                    name: v.name,
                    sku: v.sku,
                    barcode: v.barcode,
                    price: v.price,
                    cost: v.cost,
                    options: [v.option1Value, v.option2Value, v.option3Value]
                      .filter(Boolean)
                      .join(" / "),
                    inventoryByStore: inventoryFor(v.externalId),
                  }))
                : [],
            };
          });

          if (!products.length) {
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
              returned: products.length,
            },
            products,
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
          const conditions = [
            eq(mirroredCustomers.tenantId, tenantId),
            isNull(mirroredCustomers.deletedAt),
          ];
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
              customerCode: mirroredCustomers.customerCode,
              city: mirroredCustomers.city,
              note: mirroredCustomers.note,
              totalVisits: mirroredCustomers.totalVisits,
              totalSpent: mirroredCustomers.totalSpent,
              totalPoints: mirroredCustomers.totalPoints,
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
          const conditions = [
            eq(mirroredEmployees.tenantId, tenantId),
            isNull(mirroredEmployees.deletedAt),
          ];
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
              role: mirroredEmployees.role,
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
              website: mirroredSuppliers.website,
              city: mirroredSuppliers.city,
              countryCode: mirroredSuppliers.countryCode,
              note: mirroredSuppliers.note,
            })
            .from(mirroredSuppliers)
            .where(
              and(
                eq(mirroredSuppliers.tenantId, tenantId),
                isNull(mirroredSuppliers.deletedAt),
              ),
            )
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

    query_expenses: tool({
      description:
        "Consulta gastos/egresos Solo Local del tenant (Postgres). Excluye soft-deleted. Nunca Loyverse.",
      inputSchema: z.object({
        category: z.string().optional(),
        paymentMethod: z.string().optional(),
        q: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ category, paymentMethod, q, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_local",
          };
        }
        try {
          const db = getDb();
          const conditions = [
            eq(expenses.tenantId, tenantId),
            isNull(expenses.deletedAt),
          ];
          if (category?.trim()) {
            conditions.push(eq(expenses.category, category.trim()));
          }
          if (paymentMethod?.trim()) {
            conditions.push(eq(expenses.paymentMethod, paymentMethod.trim()));
          }
          if (q?.trim()) {
            const needle = likeNeedle(q);
            conditions.push(
              sql`(lower(${expenses.concept}) like ${needle} or lower(coalesce(${expenses.payee}, '')) like ${needle} or lower(coalesce(${expenses.notes}, '')) like ${needle})`,
            );
          }
          const rows = await db
            .select({
              id: expenses.id,
              expenseDate: expenses.expenseDate,
              category: expenses.category,
              concept: expenses.concept,
              payee: expenses.payee,
              paymentMethod: expenses.paymentMethod,
              amount: expenses.amount,
              status: expenses.status,
              receiptNumber: expenses.receiptNumber,
            })
            .from(expenses)
            .where(and(...conditions))
            .orderBy(desc(expenses.expenseDate))
            .limit(limit ?? 40);
          if (!rows.length) {
            return {
              status: "empty" as const,
              message: "Sin gastos locales (activos).",
              tenantId,
              source: "postgres_local",
            };
          }
          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_local",
            expenses: rows,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando gastos",
            source: "postgres_local",
          };
        }
      },
    }),

    query_payroll: tool({
      description:
        "Consulta movimientos y pagos de nómina Solo Local. Incluye los pagos ya realizados (estado pagado) generados desde Nómina Fija y Gastos de Personal, con fecha, monto y método de pago. No incluye pagos futuros ni soft-deleted. Las condiciones pactadas están en query_fixed_payroll y query_staff_expenses; no las sumes otra vez como si fueran pagos adicionales. Nunca Loyverse.",
      inputSchema: z.object({
        employeeName: z.string().optional(),
        status: z.enum(["pendiente", "pagado"]).optional(),
        q: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ employeeName, status, q, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_local",
          };
        }
        try {
          await generatePayrollPayments(tenantId);
          const db = getDb();
          const conditions = [
            eq(payrollRuns.tenantId, tenantId),
            isNull(payrollRuns.deletedAt),
          ];
          if (status) {
            conditions.push(eq(payrollRuns.status, status));
          }
          if (employeeName?.trim()) {
            conditions.push(
              sql`lower(${payrollRuns.employeeName}) like ${likeNeedle(employeeName)}`,
            );
          }
          if (q?.trim()) {
            const needle = likeNeedle(q);
            conditions.push(
              sql`(lower(${payrollRuns.employeeName}) like ${needle} or lower(coalesce(${payrollRuns.notes}, '')) like ${needle} or lower(${payrollRuns.status}) like ${needle})`,
            );
          }
          const rows = await db
            .select({
              id: payrollRuns.id,
              employeeExternalId: payrollRuns.employeeExternalId,
              employeeName: payrollRuns.employeeName,
              periodStart: payrollRuns.periodStart,
              periodEnd: payrollRuns.periodEnd,
              baseSalary: payrollRuns.baseSalary,
              overtimePay: payrollRuns.overtimePay,
              commissions: payrollRuns.commissions,
              bonuses: payrollRuns.bonuses,
              deductions: payrollRuns.deductions,
              netTotal: payrollRuns.netTotal,
              paymentMethod: payrollRuns.paymentMethod,
              paidAt: payrollRuns.paidAt,
              status: payrollRuns.status,
              concept: payrollRuns.concept,
              sourceKind: payrollRuns.sourceKind,
            })
            .from(payrollRuns)
            .where(and(...conditions))
            .orderBy(desc(payrollRuns.periodEnd))
            .limit(limit ?? 40);
          if (!rows.length) {
            return {
              status: "empty" as const,
              message: "Sin nóminas locales (activas).",
              tenantId,
              source: "postgres_local",
            };
          }
          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_local",
            payroll: rows,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando nómina",
            source: "postgres_local",
          };
        }
      },
    }),

    query_fixed_payroll: tool({
      description:
        "Consulta la nómina fija (recurrente) Solo Local: salario base por empleado, frecuencia de pago, método, estado, fecha del primer pago y próximo pago. El próximo pago se calcula desde el primer pago y la frecuencia. Son condiciones pactadas; los pagos ya realizados están en query_payroll. Excluye soft-deleted. Nunca Loyverse.",
      inputSchema: z.object({
        employeeName: z.string().optional(),
        status: z.enum(RECURRING_STATUSES).optional(),
        frequency: z.enum(FIXED_PAYROLL_FREQUENCIES).optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ employeeName, status, frequency, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_local",
          };
        }
        try {
          const db = getDb();
          const conditions = [
            eq(fixedPayroll.tenantId, tenantId),
            isNull(fixedPayroll.deletedAt),
          ];
          if (status) conditions.push(eq(fixedPayroll.status, status));
          if (frequency) conditions.push(eq(fixedPayroll.frequency, frequency));
          if (employeeName?.trim()) {
            conditions.push(
              sql`lower(${fixedPayroll.employeeName}) like ${likeNeedle(employeeName)}`,
            );
          }
          const rows = await db
            .select()
            .from(fixedPayroll)
            .where(and(...conditions))
            .orderBy(asc(fixedPayroll.employeeName))
            .limit(limit ?? 40);
          if (!rows.length) {
            return {
              status: "empty" as const,
              message: "Sin nómina fija registrada.",
              tenantId,
              source: "postgres_local",
            };
          }
          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_local",
            fixedPayroll: rows.map((r) => ({
              id: r.id,
              employeeExternalId: r.employeeExternalId,
              employeeName: r.employeeName,
              baseSalary: r.baseSalary,
              frequency: r.frequency,
              paymentMethod: r.paymentMethod,
              status: r.status,
              firstPayment: ymdFromUnknown(r.firstPaymentDate ?? r.anchorDate),
              nextPayment: fixedNextPayment(r),
            })),
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando nómina fija",
            source: "postgres_local",
          };
        }
      },
    }),

    query_staff_expenses: tool({
      description:
        "Consulta gastos de personal Solo Local (seguro médico, seguro social, comida, transporte, bonos, beneficios fijos), por empleado o generales, con método de pago. frequency=unico es un gasto puntual en expenseDate; las demás frecuencias son recurrentes desde expenseDate con nextPayment. Los pagos ya realizados aparecen en query_payroll. Excluye soft-deleted. Nunca Loyverse.",
      inputSchema: z.object({
        employeeName: z
          .string()
          .optional()
          .describe("Nombre del empleado, o 'general' para gastos sin empleado"),
        category: z
          .string()
          .optional()
          .describe(
            `Categoría: ${STAFF_EXPENSE_CATEGORIES.map((c) => c.value).join(", ")}`,
          ),
        status: z.enum(STAFF_EXPENSE_STATUSES).optional(),
        frequency: z.enum(STAFF_EXPENSE_FREQUENCIES).optional(),
        q: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ employeeName, category, status, frequency, q, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_local",
          };
        }
        try {
          const db = getDb();
          const conditions = [
            eq(staffExpenses.tenantId, tenantId),
            isNull(staffExpenses.deletedAt),
          ];
          if (status) conditions.push(eq(staffExpenses.status, status));
          if (frequency) {
            conditions.push(eq(staffExpenses.frequency, frequency));
          }
          const employee = employeeName?.trim().toLowerCase();
          if (employee === "general") {
            conditions.push(isNull(staffExpenses.employeeExternalId));
          } else if (employee) {
            conditions.push(
              sql`lower(coalesce(${staffExpenses.employeeName}, '')) like ${likeNeedle(employee)}`,
            );
          }
          if (category?.trim()) {
            const wanted = category
              .trim()
              .toLowerCase()
              .normalize("NFD")
              .replace(/[\u0300-\u036f]/g, "")
              .replace(/\s+/g, "_");
            conditions.push(
              sql`lower(${staffExpenses.category}) like ${likeNeedle(wanted)}`,
            );
          }
          if (q?.trim()) {
            const needle = likeNeedle(q);
            conditions.push(
              sql`(lower(${staffExpenses.concept}) like ${needle} or lower(coalesce(${staffExpenses.employeeName}, '')) like ${needle} or lower(coalesce(${staffExpenses.notes}, '')) like ${needle})`,
            );
          }
          const rows = await db
            .select()
            .from(staffExpenses)
            .where(and(...conditions))
            .orderBy(desc(staffExpenses.expenseDate))
            .limit(limit ?? 40);
          if (!rows.length) {
            return {
              status: "empty" as const,
              message: "Sin gastos de personal registrados.",
              tenantId,
              source: "postgres_local",
            };
          }
          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_local",
            staffExpenses: rows.map((r) => ({
              id: r.id,
              employeeExternalId: r.employeeExternalId,
              employeeName: r.employeeName ?? GENERAL_STAFF_LABEL,
              category: r.category,
              concept: r.concept,
              amount: r.amount,
              frequency: r.frequency,
              paymentMethod: r.paymentMethod,
              expenseDate: ymdFromUnknown(r.expenseDate),
              nextPayment: staffNextPayment(r),
              status: r.status,
              notes: r.notes,
            })),
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando gastos de personal",
            source: "postgres_local",
          };
        }
      },
    }),

    query_partners: tool({
      description:
        "Consulta socios Solo Local (participación en utilidad neta). Excluye soft-deleted. Nunca Loyverse. Incluye total % asignado.",
      inputSchema: z.object({
        status: z.enum(["activo", "inactivo"]).optional(),
        q: z.string().optional(),
        limit: z.number().int().min(1).max(50).optional(),
      }),
      execute: async ({ status, q, limit }) => {
        if (!tenantId) {
          return {
            status: "not_connected" as const,
            message: "Sin contexto de tenant.",
            source: "postgres_local",
          };
        }
        try {
          const db = getDb();
          const conditions = [
            eq(partners.tenantId, tenantId),
            isNull(partners.deletedAt),
          ];
          if (status) {
            conditions.push(eq(partners.status, status));
          }
          if (q?.trim()) {
            const needle = likeNeedle(q);
            conditions.push(
              sql`(lower(${partners.fullName}) like ${needle} or lower(coalesce(${partners.email}, '')) like ${needle} or lower(coalesce(${partners.phone}, '')) like ${needle} or lower(coalesce(${partners.notes}, '')) like ${needle})`,
            );
          }
          const rows = await db
            .select({
              id: partners.id,
              fullName: partners.fullName,
              phone: partners.phone,
              email: partners.email,
              ownershipPercent: partners.ownershipPercent,
              capital: partners.capital,
              joinedAt: partners.joinedAt,
              status: partners.status,
              notes: partners.notes,
            })
            .from(partners)
            .where(and(...conditions))
            .orderBy(asc(partners.fullName))
            .limit(limit ?? 40);
          const [sumRow] = await db
            .select({
              total: sql<string>`coalesce(sum(${partners.ownershipPercent}), 0)`,
            })
            .from(partners)
            .where(
              and(
                eq(partners.tenantId, tenantId),
                isNull(partners.deletedAt),
              ),
            );
          const totalOwnershipPercent = Number(sumRow?.total ?? 0);
          if (!rows.length) {
            return {
              status: "empty" as const,
              message: "Sin socios locales (activos).",
              tenantId,
              source: "postgres_local",
              totalOwnershipPercent: Number.isFinite(totalOwnershipPercent)
                ? totalOwnershipPercent
                : 0,
            };
          }
          return {
            status: "ok" as const,
            tenantId,
            source: "postgres_local",
            totalOwnershipPercent: Number.isFinite(totalOwnershipPercent)
              ? totalOwnershipPercent
              : 0,
            partners: rows,
          };
        } catch (err) {
          return {
            status: "error" as const,
            message:
              err instanceof Error
                ? err.message
                : "Error consultando socios",
            source: "postgres_local",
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
