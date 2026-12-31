import { canManageExpenses } from "@/modules/datos/expense-categories";
import { NextRequest, NextResponse } from "next/server";
import { and, asc, desc, eq, gte, inArray, lte, sql } from "drizzle-orm";
import {
  getAppSession,
  sessionHasPermission,
} from "@/lib/auth/session";
import { PERMISSIONS } from "@/modules/rbac/permissions";
import { getDb } from "@/lib/db/client";
import {
  partners,
  payrollRuns,
  recurringExpenses,
  mirroredCategories,
  mirroredCustomers,
  mirroredDiscounts,
  mirroredEmployees,
  mirroredInventoryLevels,
  mirroredItems,
  mirroredModifiers,
  mirroredPaymentTypes,
  mirroredPosDevices,
  mirroredReceiptLines,
  mirroredReceipts,
  mirroredShifts,
  mirroredSuppliers,
  mirroredTaxes,
  mirroredVariants,
  stores,
} from "@/lib/db/schema";
import { resolveDataTenantId } from "@/lib/tenancy/data-tenant";
import {
  isRealVariantSet,
  isSoleDefaultVariantSet,
} from "@/modules/sync/loyverse-item-shape";
import {
  loadGastosWithProjections,
  mapRecurringTemplate,
} from "@/modules/datos/project-expenses";
import { loadPayrollPlanRows } from "@/modules/datos/payroll-plan-store";
import { generatePayrollPayments } from "@/modules/datos/payroll-payments";
import {
  isBoDatosResource,
  loadBoDatosRows,
} from "@/modules/datos/backoffice-rows";

/**
 * Top-level browser resources. Variants + inventory nest under productos
 * (not separate module tiles).
 */
const RESOURCES = [
  "productos",
  "categorias",
  "clientes",
  "empleados",
  "proveedores",
  "descuentos",
  "modificadores",
  "tipos_pago",
  "impuestos",
  "dispositivos_pos",
  "tiendas",
  "turnos",
  "recibos",
  "ordenes_compra",
  "ajustes_stock",
  "recuentos",
  "ponche_horas",
  "gastos",
  "socios",
  "nomina",
  "nomina_fija",
  "gastos_personal",
] as const;

type Resource = (typeof RESOURCES)[number];

function isResource(v: string): v is Resource {
  return (RESOURCES as readonly string[]).includes(v);
}

export async function GET(req: NextRequest) {
  const session = await getAppSession();
  if (!session) {
    return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  }
  if (
    !sessionHasPermission(session, PERMISSIONS.DATA_MANAGE) &&
    !sessionHasPermission(session, PERMISSIONS.SETTINGS_MANAGE) &&
    !sessionHasPermission(session, PERMISSIONS.AUDIT_READ)
  ) {
    return NextResponse.json({ error: "Sin permiso" }, { status: 403 });
  }
  const tenantId = resolveDataTenantId(session.tenantId);
  const resource = (req.nextUrl.searchParams.get("resource") ??
    "productos") as string;
  const q = req.nextUrl.searchParams.get("q")?.trim().toLowerCase() ?? "";
  // Historical mirrors (receipts ~10k+) need a higher ceiling than the old 1k cap.
  const limit = Math.min(
    25_000,
    Math.max(1, Number(req.nextUrl.searchParams.get("limit") ?? 200) || 200),
  );
  const includeDeleted =
    req.nextUrl.searchParams.get("includeDeleted") === "1";
  const dateFromRaw = req.nextUrl.searchParams.get("dateFrom")?.trim() ?? "";
  const dateToRaw = req.nextUrl.searchParams.get("dateTo")?.trim() ?? "";
  const dateFrom =
    /^\d{4}-\d{2}-\d{2}$/.test(dateFromRaw) ? dateFromRaw : "";
  const dateTo = /^\d{4}-\d{2}-\d{2}$/.test(dateToRaw) ? dateToRaw : "";
  const dateFromAt = dateFrom
    ? new Date(`${dateFrom}T00:00:00.000Z`)
    : null;
  const dateToAt = dateTo ? new Date(`${dateTo}T23:59:59.999Z`) : null;

  if (!isResource(resource)) {
    return NextResponse.json(
      { error: "resource inválido", resources: RESOURCES },
      { status: 400 },
    );
  }

  if (isBoDatosResource(resource)) {
    const data = await loadBoDatosRows({
      tenantId,
      resource,
      limit,
      dateFromAt,
      dateToAt,
    });
    return NextResponse.json({
      tenantId,
      resource,
      ...data,
    });
  }

  const db = getDb();
  const needle = q ? `%${q}%` : null;

  if (resource === "productos") {
    const items = await db
      .select({
        id: mirroredItems.id,
        externalId: mirroredItems.externalId,
        name: mirroredItems.name,
        description: mirroredItems.description,
        categoryExternalId: mirroredItems.categoryExternalId,
        trackStock: mirroredItems.trackStock,
        sku: mirroredItems.sku,
        barcode: mirroredItems.barcode,
        price: mirroredItems.price,
        cost: mirroredItems.cost,
        option1Name: mirroredItems.option1Name,
        option2Name: mirroredItems.option2Name,
        option3Name: mirroredItems.option3Name,
        taxExternalIds: mirroredItems.taxExternalIds,
        modifierExternalIds: mirroredItems.modifierExternalIds,
        deletedAt: mirroredItems.deletedAt,
        updatedAt: mirroredItems.updatedAt,
      })
      .from(mirroredItems)
      .where(
        and(
          eq(mirroredItems.tenantId, tenantId),
          includeDeleted ? undefined : sql`${mirroredItems.deletedAt} is null`,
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
      .limit(limit);

    const itemIds = items.map((i) => i.externalId);
    const categoryIds = Array.from(
      new Set(
        items
          .map((i) => i.categoryExternalId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const taxIdSet = new Set<string>();
    const modifierIdSet = new Set<string>();
    for (const item of items) {
      for (const id of item.taxExternalIds ?? []) taxIdSet.add(id);
      for (const id of item.modifierExternalIds ?? []) modifierIdSet.add(id);
    }

    const [variants, categories, storeRows, taxRows, modifierRows] =
      await Promise.all([
        itemIds.length === 0
          ? Promise.resolve([])
          : db
              .select({
                id: mirroredVariants.id,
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
                deletedAt: mirroredVariants.deletedAt,
              })
              .from(mirroredVariants)
              .where(
                and(
                  eq(mirroredVariants.tenantId, tenantId),
                  inArray(mirroredVariants.itemExternalId, itemIds),
                  includeDeleted
                    ? undefined
                    : sql`${mirroredVariants.deletedAt} is null`,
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
                  inArray(mirroredModifiers.externalId, Array.from(modifierIdSet)),
                ),
              ),
      ]);

    const variantIds = variants.map((v) => v.externalId);
    const levels =
      variantIds.length === 0
        ? []
        : await db
            .select({
              variantExternalId: mirroredInventoryLevels.variantExternalId,
              storeExternalId: mirroredInventoryLevels.storeExternalId,
              inStock: mirroredInventoryLevels.inStock,
            })
            .from(mirroredInventoryLevels)
            .where(
              and(
                eq(mirroredInventoryLevels.tenantId, tenantId),
                inArray(mirroredInventoryLevels.variantExternalId, variantIds),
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
      taxRows.map((t) => [t.externalId, t.name ?? t.externalId]),
    );
    const modifierNameById = new Map(
      modifierRows.map((m) => [m.externalId, m.name ?? m.externalId]),
    );

    function mapInventory(
      variantExternalId: string,
    ): { storeExternalId: string; storeName: string; inStock: number | null }[] {
      return levels
        .filter((l) => l.variantExternalId === variantExternalId)
        .map((l) => ({
          storeExternalId: l.storeExternalId,
          storeName:
            storeNameByRef.get(l.storeExternalId) ?? l.storeExternalId,
          inStock: l.inStock,
        }));
    }

    const rows = items.map((item) => {
      const itemVariants = variants.filter(
        (v) => v.itemExternalId === item.externalId,
      );
      const real = isRealVariantSet(itemVariants);
      const soleDefault = isSoleDefaultVariantSet(itemVariants);
      const inventorySourceIds = soleDefault
        ? itemVariants[0]
          ? [itemVariants[0].externalId]
          : []
        : itemVariants.map((v) => v.externalId);
      const inventoryByStore = inventorySourceIds.flatMap((id) =>
        mapInventory(id),
      );
      // Collapse duplicate stores when summing sole-default / multi lines.
      const inventoryCollapsed = new Map<
        string,
        { storeExternalId: string; storeName: string; inStock: number | null }
      >();
      for (const inv of inventoryByStore) {
        const prev = inventoryCollapsed.get(inv.storeExternalId);
        if (!prev) {
          inventoryCollapsed.set(inv.storeExternalId, { ...inv });
        } else if (inv.inStock != null) {
          prev.inStock = (prev.inStock ?? 0) + inv.inStock;
        }
      }
      const inventory = Array.from(inventoryCollapsed.values());
      // One store → quantity only; multiple stores → "Store: qty".
      const inventoryLabel =
        inventory.length === 0
          ? "—"
          : inventory.length === 1
            ? String(inventory[0]!.inStock ?? "—")
            : inventory
                .map((inv) => `${inv.storeName}: ${inv.inStock ?? "—"}`)
                .join(" · ");

      const taxNames = (item.taxExternalIds ?? [])
        .map((id) => taxNameById.get(id) ?? id)
        .filter(Boolean);
      const modifierNames = (item.modifierExternalIds ?? [])
        .map((id) => modifierNameById.get(id) ?? id)
        .filter(Boolean);

      const allVariantsWithInv = itemVariants.map((v) => ({
        ...v,
        inventory: mapInventory(v.externalId),
      }));
      const nestedVariants = real ? allVariantsWithInv : [];

      return {
        id: item.id,
        externalId: item.externalId,
        name: item.name,
        description: item.description,
        categoryExternalId: item.categoryExternalId,
        category:
          (item.categoryExternalId &&
            categoryNameById.get(item.categoryExternalId)) ||
          item.categoryExternalId ||
          "—",
        sku: item.sku ?? (soleDefault ? itemVariants[0]?.sku : null) ?? null,
        barcode:
          item.barcode ?? (soleDefault ? itemVariants[0]?.barcode : null) ?? null,
        price: item.price ?? (soleDefault ? itemVariants[0]?.price : null) ?? null,
        cost: item.cost ?? (soleDefault ? itemVariants[0]?.cost : null) ?? null,
        option1Name: item.option1Name,
        option2Name: item.option2Name,
        option3Name: item.option3Name,
        trackStock: item.trackStock,
        inventory: inventoryLabel,
        taxes: taxNames.length ? taxNames.join(", ") : "—",
        modifiers: modifierNames.length ? modifierNames.join(", ") : "—",
        deletedAt: item.deletedAt,
        updatedAt: item.updatedAt,
        hasRealVariants: real,
        variants: nestedVariants,
        /** Full variant list for the edit drawer (includes sole default). */
        editVariants: allVariantsWithInv,
        variantCount: nestedVariants.length,
        inventoryByStore: inventory,
      };
    });

    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      nested: ["variants", "inventory"],
      writableResource: "items",
      rows,
    });
  }

  if (resource === "categorias") {
    const rows = await db
      .select({
        id: mirroredCategories.id,
        externalId: mirroredCategories.externalId,
        name: mirroredCategories.name,
        color: mirroredCategories.color,
        deletedAt: mirroredCategories.deletedAt,
      })
      .from(mirroredCategories)
      .where(
        and(
          eq(mirroredCategories.tenantId, tenantId),
          includeDeleted
            ? undefined
            : sql`${mirroredCategories.deletedAt} is null`,
          needle
            ? sql`lower(coalesce(${mirroredCategories.name}, '')) like ${needle}`
            : undefined,
        ),
      )
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: "categories",
      rows,
    });
  }
  if (resource === "clientes") {
    const rows = await db
      .select({
        id: mirroredCustomers.id,
        externalId: mirroredCustomers.externalId,
        name: mirroredCustomers.name,
        email: mirroredCustomers.email,
        phoneNumber: mirroredCustomers.phoneNumber,
        address: mirroredCustomers.address,
        city: mirroredCustomers.city,
        region: mirroredCustomers.region,
        postalCode: mirroredCustomers.postalCode,
        countryCode: mirroredCustomers.countryCode,
        customerCode: mirroredCustomers.customerCode,
        note: mirroredCustomers.note,
        firstVisit: mirroredCustomers.firstVisit,
        lastVisit: mirroredCustomers.lastVisit,
        totalVisits: mirroredCustomers.totalVisits,
        totalSpent: mirroredCustomers.totalSpent,
        totalPoints: mirroredCustomers.totalPoints,
        deletedAt: mirroredCustomers.deletedAt,
        permanentDeletionAt: mirroredCustomers.permanentDeletionAt,
        updatedAt: mirroredCustomers.updatedAt,
      })
      .from(mirroredCustomers)
      .where(
        and(
          eq(mirroredCustomers.tenantId, tenantId),
          includeDeleted
            ? undefined
            : sql`${mirroredCustomers.deletedAt} is null`,
          needle
            ? sql`(lower(coalesce(${mirroredCustomers.name}, '')) like ${needle} or lower(coalesce(${mirroredCustomers.email}, '')) like ${needle} or lower(coalesce(${mirroredCustomers.phoneNumber}, '')) like ${needle} or lower(coalesce(${mirroredCustomers.customerCode}, '')) like ${needle})`
            : undefined,
        ),
      )
      .orderBy(desc(mirroredCustomers.totalSpent))
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: "customers",
      rows,
    });
  }
  if (resource === "empleados") {
    const rows = await db
      .select({
        id: mirroredEmployees.id,
        externalId: mirroredEmployees.externalId,
        name: mirroredEmployees.name,
        email: mirroredEmployees.email,
        isOwner: mirroredEmployees.isOwner,
        rol: mirroredEmployees.role,
        deletedAt: mirroredEmployees.deletedAt,
      })
      .from(mirroredEmployees)
      .where(
        and(
          eq(mirroredEmployees.tenantId, tenantId),
          includeDeleted
            ? undefined
            : sql`${mirroredEmployees.deletedAt} is null`,
          needle
            ? sql`lower(coalesce(${mirroredEmployees.name}, '')) like ${needle}`
            : undefined,
        ),
      )
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      /** Local-only role edits via mirror employees patch. */
      writableResource: "employees",
      viewOnly: false,
      rows,
    });
  }

  if (resource === "gastos") {
    const view = req.nextUrl.searchParams.get("view")?.trim() ?? "";
    if (view === "recurrentes") {
      const templates = await db
        .select()
        .from(recurringExpenses)
        .where(
          and(
            eq(recurringExpenses.tenantId, tenantId),
            includeDeleted
              ? undefined
              : sql`${recurringExpenses.deletedAt} is null`,
            needle
              ? sql`(
                  lower(${recurringExpenses.concept}) like ${needle}
                  or lower(coalesce(${recurringExpenses.description}, '')) like ${needle}
                  or lower(coalesce(${recurringExpenses.payee}, '')) like ${needle}
                )`
              : undefined,
          ),
        )
        .orderBy(desc(recurringExpenses.updatedAt))
        .limit(limit);
      return NextResponse.json({
        tenantId,
        resource,
        editable: false,
        writableResource: "gastos_recurrentes",
        viewOnly: false,
        rows: templates.map(mapRecurringTemplate),
      });
    }

    const rows = await loadGastosWithProjections({
      tenantId,
      includeDeleted,
      dateFrom,
      dateTo,
      needle: needle ?? null,
      limit,
    });
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: "gastos",
      viewOnly: false,
      canExtract: canManageExpenses(session),
      rows,
    });
  }

  if (resource === "socios") {
    const rows = await db
      .select()
      .from(partners)
      .where(
        and(
          eq(partners.tenantId, tenantId),
          includeDeleted
            ? undefined
            : sql`${partners.deletedAt} is null`,
          needle
            ? sql`(
                lower(${partners.fullName}) like ${needle}
                or lower(coalesce(${partners.email}, '')) like ${needle}
                or lower(coalesce(${partners.phone}, '')) like ${needle}
                or lower(coalesce(${partners.notes}, '')) like ${needle}
              )`
            : undefined,
        ),
      )
      .orderBy(asc(partners.fullName))
      .limit(limit);
    const [sumRow] = await db
      .select({
        total: sql<string>`coalesce(sum(${partners.ownershipPercent}), 0)`,
      })
      .from(partners)
      .where(
        and(eq(partners.tenantId, tenantId), sql`${partners.deletedAt} is null`),
      );
    const totalOwnershipPercent = Number(sumRow?.total ?? 0);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: "socios",
      viewOnly: false,
      totalOwnershipPercent: Number.isFinite(totalOwnershipPercent)
        ? totalOwnershipPercent
        : 0,
      rows: rows.map((r) => ({
        id: r.id,
        nombreCompleto: r.fullName,
        telefono: r.phone ?? "—",
        email: r.email ?? "—",
        participacionPct: r.ownershipPercent,
        capital: r.capital,
        fechaIngreso: r.joinedAt,
        estado: r.status,
        notas: r.notes ?? "—",
        deletedAt: r.deletedAt,
        updatedAt: r.updatedAt,
      })),
    });
  }

  if (resource === "nomina_fija" || resource === "gastos_personal") {
    const rows = await loadPayrollPlanRows({
      resource,
      tenantId,
      includeDeleted,
      q,
      limit,
    });
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: resource,
      viewOnly: false,
      rows,
    });
  }

  if (resource === "nomina") {
    // Derived from schedules already saved for this tenant. Idempotent.
    await generatePayrollPayments(tenantId);
    const rows = await db
      .select()
      .from(payrollRuns)
      .where(
        and(
          eq(payrollRuns.tenantId, tenantId),
          includeDeleted
            ? undefined
            : sql`${payrollRuns.deletedAt} is null`,
          dateFromAt ? gte(payrollRuns.periodEnd, dateFromAt) : undefined,
          dateToAt ? lte(payrollRuns.periodStart, dateToAt) : undefined,
          needle
            ? sql`(
                lower(${payrollRuns.employeeName}) like ${needle}
                or lower(${payrollRuns.employeeExternalId}) like ${needle}
                or lower(coalesce(${payrollRuns.notes}, '')) like ${needle}
                or lower(coalesce(${payrollRuns.concept}, '')) like ${needle}
                or lower(${payrollRuns.status}) like ${needle}
              )`
            : undefined,
        ),
      )
      .orderBy(desc(payrollRuns.periodEnd))
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: "nomina",
      viewOnly: false,
      rows: rows.map((r) => ({
        id: r.id,
        empleado: r.employeeName,
        employeeExternalId: r.employeeExternalId,
        concepto: r.concept ?? "—",
        periodoInicio: r.periodStart,
        periodoFin: r.periodEnd,
        salarioBase: r.baseSalary,
        horasExtra: r.overtimePay,
        comisiones: r.commissions,
        bonos: r.bonuses,
        deducciones: r.deductions,
        totalNeto: r.netTotal,
        metodoPago: r.paymentMethod,
        fechaPago: r.paidAt,
        estado: r.status,
        notas: r.notes ?? "—",
        deletedAt: r.deletedAt,
        updatedAt: r.updatedAt,
      })),
    });
  }

  if (resource === "proveedores") {
    const rows = await db
      .select({
        id: mirroredSuppliers.id,
        externalId: mirroredSuppliers.externalId,
        name: mirroredSuppliers.name,
        contact: mirroredSuppliers.contact,
        email: mirroredSuppliers.email,
        phoneNumber: mirroredSuppliers.phoneNumber,
        website: mirroredSuppliers.website,
        address1: mirroredSuppliers.address1,
        address2: mirroredSuppliers.address2,
        city: mirroredSuppliers.city,
        region: mirroredSuppliers.region,
        postalCode: mirroredSuppliers.postalCode,
        countryCode: mirroredSuppliers.countryCode,
        note: mirroredSuppliers.note,
        deletedAt: mirroredSuppliers.deletedAt,
        updatedAt: mirroredSuppliers.updatedAt,
      })
      .from(mirroredSuppliers)
      .where(
        and(
          eq(mirroredSuppliers.tenantId, tenantId),
          includeDeleted
            ? undefined
            : sql`${mirroredSuppliers.deletedAt} is null`,
          needle
            ? sql`(lower(coalesce(${mirroredSuppliers.name}, '')) like ${needle} or lower(coalesce(${mirroredSuppliers.contact}, '')) like ${needle} or lower(coalesce(${mirroredSuppliers.email}, '')) like ${needle} or lower(coalesce(${mirroredSuppliers.phoneNumber}, '')) like ${needle} or lower(coalesce(${mirroredSuppliers.city}, '')) like ${needle})`
            : undefined,
        ),
      )
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: "suppliers",
      rows,
    });
  }
  if (resource === "descuentos") {
    const [discountRows, storeRows] = await Promise.all([
      db
        .select({
          id: mirroredDiscounts.id,
          externalId: mirroredDiscounts.externalId,
          name: mirroredDiscounts.name,
          type: mirroredDiscounts.type,
          discountAmount: mirroredDiscounts.discountAmount,
          discountPercent: mirroredDiscounts.discountPercent,
          restrictedAccess: mirroredDiscounts.restrictedAccess,
          storeExternalIds: mirroredDiscounts.storeExternalIds,
          deletedAt: mirroredDiscounts.deletedAt,
          updatedAt: mirroredDiscounts.updatedAt,
        })
        .from(mirroredDiscounts)
        .where(
          and(
            eq(mirroredDiscounts.tenantId, tenantId),
            includeDeleted
              ? undefined
              : sql`${mirroredDiscounts.deletedAt} is null`,
            needle
              ? sql`lower(coalesce(${mirroredDiscounts.name}, '')) like ${needle}`
              : undefined,
          ),
        )
        .limit(limit),
      db
        .select({
          externalRef: stores.externalRef,
          name: stores.name,
        })
        .from(stores)
        .where(eq(stores.tenantId, tenantId)),
    ]);
    const storeNameByRef = new Map(
      storeRows
        .filter((s) => s.externalRef)
        .map((s) => [s.externalRef as string, s.name ?? s.externalRef!]),
    );
    const rows = discountRows.map((d) => {
      const ids = Array.isArray(d.storeExternalIds)
        ? d.storeExternalIds.filter(Boolean)
        : [];
      const storeNames = ids.map(
        (id) => storeNameByRef.get(id) ?? id,
      );
      return {
        ...d,
        stores: storeNames.length ? storeNames.join(", ") : "Todas",
      };
    });
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: "discounts",
      rows,
    });
  }
  if (resource === "modificadores") {
    const rows = await db
      .select({
        id: mirroredModifiers.id,
        externalId: mirroredModifiers.externalId,
        name: mirroredModifiers.name,
        position: mirroredModifiers.position,
        deletedAt: mirroredModifiers.deletedAt,
      })
      .from(mirroredModifiers)
      .where(
        and(
          eq(mirroredModifiers.tenantId, tenantId),
          includeDeleted
            ? undefined
            : sql`${mirroredModifiers.deletedAt} is null`,
        ),
      )
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: "modifiers",
      rows,
    });
  }
  if (resource === "tipos_pago") {
    const rows = await db
      .select()
      .from(mirroredPaymentTypes)
      .where(
        and(
          eq(mirroredPaymentTypes.tenantId, tenantId),
          includeDeleted
            ? undefined
            : sql`${mirroredPaymentTypes.deletedAt} is null`,
        ),
      )
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: null,
      rows,
    });
  }
  if (resource === "impuestos") {
    const rows = await db
      .select()
      .from(mirroredTaxes)
      .where(
        and(
          eq(mirroredTaxes.tenantId, tenantId),
          includeDeleted
            ? undefined
            : sql`${mirroredTaxes.deletedAt} is null`,
        ),
      )
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: "taxes",
      rows,
    });
  }
  if (resource === "dispositivos_pos") {
    const rows = await db
      .select()
      .from(mirroredPosDevices)
      .where(
        and(
          eq(mirroredPosDevices.tenantId, tenantId),
          includeDeleted
            ? undefined
            : sql`${mirroredPosDevices.deletedAt} is null`,
        ),
      )
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: "pos_devices",
      rows,
    });
  }
  if (resource === "tiendas") {
    const rows = await db
      .select({
        id: stores.id,
        name: stores.name,
        externalRef: stores.externalRef,
        updatedAt: stores.updatedAt,
      })
      .from(stores)
      .where(eq(stores.tenantId, tenantId))
      .limit(limit);
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: null,
      rows,
    });
  }
  if (resource === "turnos") {
    const [shiftRows, storeRows, employeeRows, posRows, paymentTypeRows] =
      await Promise.all([
        db
          .select()
          .from(mirroredShifts)
          .where(
            and(
              eq(mirroredShifts.tenantId, tenantId),
              dateFromAt
                ? gte(mirroredShifts.openedAt, dateFromAt)
                : undefined,
              dateToAt ? lte(mirroredShifts.openedAt, dateToAt) : undefined,
            ),
          )
          .orderBy(desc(mirroredShifts.openedAt))
          .limit(limit),
        db
          .select({
            name: stores.name,
            externalRef: stores.externalRef,
          })
          .from(stores)
          .where(eq(stores.tenantId, tenantId)),
        db
          .select({
            name: mirroredEmployees.name,
            externalId: mirroredEmployees.externalId,
          })
          .from(mirroredEmployees)
          .where(eq(mirroredEmployees.tenantId, tenantId)),
        db
          .select({
            name: mirroredPosDevices.name,
            externalId: mirroredPosDevices.externalId,
          })
          .from(mirroredPosDevices)
          .where(eq(mirroredPosDevices.tenantId, tenantId)),
        db
          .select({
            name: mirroredPaymentTypes.name,
            externalId: mirroredPaymentTypes.externalId,
          })
          .from(mirroredPaymentTypes)
          .where(eq(mirroredPaymentTypes.tenantId, tenantId)),
      ]);
    const storeNameByRef = new Map(
      storeRows
        .filter((s) => s.externalRef)
        .map((s) => [s.externalRef as string, s.name ?? s.externalRef!]),
    );
    const employeeNameById = new Map(
      employeeRows.map((e) => [e.externalId, e.name ?? e.externalId]),
    );
    const posNameById = new Map(
      posRows.map((p) => [p.externalId, p.name ?? p.externalId]),
    );
    const paymentNameById = new Map(
      paymentTypeRows.map((p) => [p.externalId, p.name ?? p.externalId]),
    );
    const rows = shiftRows.map((s) => {
      const paymentsRaw = Array.isArray(s.payments) ? s.payments : [];
      const cashMovementsRaw = Array.isArray(s.cashMovements)
        ? s.cashMovements
        : [];
      const taxes = Array.isArray(s.taxes) ? s.taxes : [];
      const payments: Record<string, unknown>[] = paymentsRaw.map((p) => {
        const typeId =
          typeof p.payment_type_id === "string" ? p.payment_type_id : "";
        const name =
          (typeId && paymentNameById.get(typeId)) || "Pago desconocido";
        // Never expose raw payment_type_id in UI rows — titles only.
        return {
          payment_type_name: name,
          money_amount: p.money_amount ?? null,
        };
      });
      const cashMovements: Record<string, unknown>[] = cashMovementsRaw.map(
        (m) => {
          const empId =
            typeof m.employee_id === "string" ? m.employee_id : "";
          const empName =
            (empId && employeeNameById.get(empId)) || null;
          const typeRaw =
            typeof m.type === "string" ? m.type.toUpperCase() : "";
          const typeLabel =
            typeRaw === "PAY_IN"
              ? "Entrada"
              : typeRaw === "PAY_OUT"
                ? "Salida"
                : typeRaw || "—";
          return {
            type: typeRaw || null,
            typeLabel,
            money_amount: m.money_amount ?? null,
            comment: m.comment ?? null,
            created_at: m.created_at ?? null,
            employee_name: empName,
          };
        },
      );
      const pagos = payments.length
        ? payments
            .map((p) => {
              const name = String(p.payment_type_name ?? "Pago desconocido");
              const amount =
                p.money_amount != null ? String(p.money_amount) : "—";
              return `${name}: ${amount}`;
            })
            .join(" · ")
        : "—";
      const toNum = (v: unknown): number | null => {
        if (v == null || v === "") return null;
        const n = typeof v === "number" ? v : Number(String(v));
        return Number.isFinite(n) ? n : null;
      };
      const expectedN = toNum(s.expectedCash);
      const actualN = toNum(s.actualCash);
      const descuadre =
        expectedN != null && actualN != null
          ? Number((actualN - expectedN).toFixed(4))
          : null;
      const openedById =
        s.openedByEmployeeExternalId ?? s.employeeExternalId ?? null;
      const closedById = s.closedByEmployeeExternalId ?? null;
      return {
        id: s.id,
        externalId: s.externalId,
        estado: s.closedAt ? "Cerrado" : "Abierto",
        store: s.storeExternalId
          ? (storeNameByRef.get(s.storeExternalId) ?? s.storeExternalId)
          : null,
        posDevice: s.posDeviceExternalId
          ? (posNameById.get(s.posDeviceExternalId) ?? s.posDeviceExternalId)
          : null,
        openedBy: openedById
          ? (employeeNameById.get(openedById) ?? openedById)
          : null,
        closedBy: closedById
          ? (employeeNameById.get(closedById) ?? closedById)
          : null,
        openedAt: s.openedAt,
        closedAt: s.closedAt,
        startingCash: s.startingCash,
        cashPayments: s.cashPayments,
        cashRefunds: s.cashRefunds,
        paidIn: s.paidIn,
        paidOut: s.paidOut,
        expectedCash: s.expectedCash,
        actualCash: s.actualCash,
        /** actual − expected; 0 = cuadrado; null if either cash field missing. */
        descuadre,
        grossSales: s.grossSales,
        refunds: s.refunds,
        discounts: s.discounts,
        netSales: s.netSales,
        tip: s.tip,
        surcharge: s.surcharge,
        pagos,
        /** @deprecated alias kept for old column prefs */
        paymentsLabel: pagos,
        cashMovementsCount: cashMovements.length,
        taxesCount: taxes.length,
        // Nested official arrays for read-only detail drawer (names only).
        taxes,
        payments,
        cashMovements,
        storeExternalId: s.storeExternalId,
        posDeviceExternalId: s.posDeviceExternalId,
        openedByEmployeeExternalId: openedById,
        closedByEmployeeExternalId: closedById,
        updatedAt: s.updatedAt,
      };
    });
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: null,
      viewOnly: true,
      rows,
    });
  }
  if (resource === "recibos") {
    const [receiptRows, storeRows, employeeRows, customerRows, posRows] =
      await Promise.all([
        db
          .select()
          .from(mirroredReceipts)
          .where(
            and(
              eq(mirroredReceipts.tenantId, tenantId),
              dateFromAt
                ? gte(mirroredReceipts.receiptDate, dateFromAt)
                : undefined,
              dateToAt
                ? lte(mirroredReceipts.receiptDate, dateToAt)
                : undefined,
            ),
          )
          .orderBy(desc(mirroredReceipts.receiptDate))
          .limit(limit),
        db
          .select({
            name: stores.name,
            externalRef: stores.externalRef,
          })
          .from(stores)
          .where(eq(stores.tenantId, tenantId)),
        db
          .select({
            name: mirroredEmployees.name,
            externalId: mirroredEmployees.externalId,
          })
          .from(mirroredEmployees)
          .where(eq(mirroredEmployees.tenantId, tenantId)),
        db
          .select({
            name: mirroredCustomers.name,
            externalId: mirroredCustomers.externalId,
          })
          .from(mirroredCustomers)
          .where(eq(mirroredCustomers.tenantId, tenantId)),
        db
          .select({
            name: mirroredPosDevices.name,
            externalId: mirroredPosDevices.externalId,
          })
          .from(mirroredPosDevices)
          .where(eq(mirroredPosDevices.tenantId, tenantId)),
      ]);
    const receiptIds = receiptRows.map((r) => r.id);
    // Batch line loads so large historical mirrors do not blow query param limits.
    const lineRows: (typeof mirroredReceiptLines.$inferSelect)[] = [];
    for (let i = 0; i < receiptIds.length; i += 500) {
      const slice = receiptIds.slice(i, i + 500);
      if (!slice.length) continue;
      const batch = await db
        .select()
        .from(mirroredReceiptLines)
        .where(
          and(
            eq(mirroredReceiptLines.tenantId, tenantId),
            inArray(mirroredReceiptLines.receiptId, slice),
          ),
        );
      lineRows.push(...batch);
    }
    const storeNameByRef = new Map(
      storeRows
        .filter((s) => s.externalRef)
        .map((s) => [s.externalRef as string, s.name ?? s.externalRef!]),
    );
    const employeeNameById = new Map(
      employeeRows.map((e) => [e.externalId, e.name ?? e.externalId]),
    );
    const customerNameById = new Map(
      customerRows.map((c) => [c.externalId, c.name ?? c.externalId]),
    );
    const posNameById = new Map(
      posRows.map((p) => [p.externalId, p.name ?? p.externalId]),
    );
    const linesByReceipt = new Map<string, typeof lineRows>();
    for (const line of lineRows) {
      const list = linesByReceipt.get(line.receiptId) ?? [];
      list.push(line);
      linesByReceipt.set(line.receiptId, list);
    }
    const rows = receiptRows.map((r) => {
      const paymentsRaw = Array.isArray(r.payments) ? r.payments : [];
      const payments: Record<string, unknown>[] = paymentsRaw.map((p) => {
        const name =
          (typeof p.name === "string" && p.name.trim()) ||
          "Pago desconocido";
        return {
          payment_type_name: name,
          type: typeof p.type === "string" ? p.type : null,
          money_amount: p.money_amount ?? null,
          paid_at: p.paid_at ?? null,
        };
      });
      const pagos = payments.length
        ? payments
            .map((p) => {
              const name = String(p.payment_type_name ?? "Pago");
              const amount =
                p.money_amount != null ? String(p.money_amount) : "—";
              return `${name}: ${amount}`;
            })
            .join(" · ")
        : "—";
      const tipoRaw = (r.receiptType ?? "").toUpperCase();
      const tipo =
        tipoRaw === "REFUND"
          ? "Reembolso"
          : tipoRaw === "SALE"
            ? "Venta"
            : r.receiptType || "—";
      const lines = (linesByReceipt.get(r.id) ?? []).map((l) => ({
        id: l.id,
        name: l.name,
        sku: l.sku,
        quantity: l.quantity,
        price: l.price,
        externalItemId: l.externalItemId,
        externalVariantId: l.externalVariantId,
      }));
      return {
        id: r.id,
        externalId: r.externalId,
        receiptNumber: r.receiptNumber,
        note: r.note,
        receiptType: r.receiptType,
        tipo,
        refundFor: r.refundFor,
        orderName: r.orderName,
        store: r.storeExternalId
          ? (storeNameByRef.get(r.storeExternalId) ?? r.storeExternalId)
          : null,
        customer: r.customerExternalId
          ? (customerNameById.get(r.customerExternalId) ??
            r.customerExternalId)
          : null,
        employee: r.employeeExternalId
          ? (employeeNameById.get(r.employeeExternalId) ??
            r.employeeExternalId)
          : null,
        posDevice: r.posDeviceExternalId
          ? (posNameById.get(r.posDeviceExternalId) ?? r.posDeviceExternalId)
          : null,
        source: r.source,
        diningOption: r.diningOption,
        totalMoney: r.totalMoney,
        totalTax: r.totalTax,
        totalDiscount: r.totalDiscount,
        tip: r.tip,
        surcharge: r.surcharge,
        pointsEarned: r.pointsEarned,
        pointsDeducted: r.pointsDeducted,
        pointsBalance: r.pointsBalance,
        receiptDate: r.receiptDate,
        cancelledAt: r.cancelledAt,
        pagos,
        lineCount: lines.length,
        payments,
        totalDiscounts: Array.isArray(r.totalDiscounts)
          ? r.totalDiscounts
          : [],
        totalTaxes: Array.isArray(r.totalTaxes) ? r.totalTaxes : [],
        lineItems: lines,
        storeExternalId: r.storeExternalId,
        customerExternalId: r.customerExternalId,
        employeeExternalId: r.employeeExternalId,
        posDeviceExternalId: r.posDeviceExternalId,
        updatedAt: r.updatedAt,
      };
    });
    return NextResponse.json({
      tenantId,
      resource,
      editable: false,
      writableResource: null,
      viewOnly: true,
      rows,
    });
  }

  return NextResponse.json(
    { error: "resource inválido", resources: RESOURCES },
    { status: 400 },
  );
}
