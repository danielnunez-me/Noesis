/**
 * Editable field specs for Gestión de datos.
 * Loyverse payloads use official API fields only
 * (@see https://developer.loyverse.com/docs/#tag/Items).
 */

export type SaveMode = "local" | "loyverse";

export type FieldType =
  | "text"
  | "textarea"
  | "number"
  | "checkbox"
  | "select"
  | "multiselect";

export type EditField = {
  key: string;
  label: string;
  type?: FieldType;
  required?: boolean;
  options?: { value: string; label: string }[];
  /** Hint shown under the field (Spanish). */
  hint?: string;
  maxLength?: number;
  /** Display-only (API read-only fields). */
  readOnly?: boolean;
};

export type VariantDraft = {
  externalId: string;
  name: string;
  sku: string;
  barcode: string;
  price: string;
  cost: string;
  option1Value: string;
  option2Value: string;
  option3Value: string;
  inventory: { storeExternalId: string; storeName: string; inStock: string }[];
};

export type ProductDraft = {
  externalId: string;
  name: string;
  description: string;
  categoryExternalId: string;
  trackStock: boolean;
  sku: string;
  barcode: string;
  price: string;
  cost: string;
  option1Name: string;
  option2Name: string;
  option3Name: string;
  variants: VariantDraft[];
};

export type SimpleDraft = Record<string, string | boolean>;

export function writableForResource(
  resource: string,
): string | null {
  const map: Record<string, string | null> = {
    productos: "items",
    categorias: "categories",
    clientes: "customers",
    proveedores: "suppliers",
    descuentos: "discounts",
    modificadores: "modifiers",
    impuestos: "taxes",
    dispositivos_pos: "pos_devices",
    empleados: "employees",
    tipos_pago: null,
    tiendas: null,
    turnos: null,
    recibos: null,
    ordenes_compra: "purchase_orders",
    ajustes_stock: "stock_adjustments",
    recuentos: "inventory_counts",
    ponche_horas: null,
    gastos: "gastos",
    socios: "socios",
    nomina: "nomina",
    nomina_fija: "nomina_fija",
    gastos_personal: "gastos_personal",
  };
  return map[resource] ?? null;
}

/** Modules that support toolbar «Nuevo» (create via drawer). */
export function canCreateForResource(resource: string): boolean {
  if (
    resource === "gastos" ||
    resource === "socios" ||
    resource === "nomina" ||
    resource === "nomina_fija" ||
    resource === "gastos_personal"
  ) {
    return true;
  }
  const w = writableForResource(resource);
  if (!w) return false;
  // Empleados: edit Rol only (no create). Timecards/shifts/receipts view-only.
  if (w === "employees") return false;
  return (
    w === "items" ||
    w === "categories" ||
    w === "customers" ||
    w === "suppliers" ||
    w === "discounts" ||
    w === "modifiers" ||
    w === "taxes" ||
    w === "pos_devices" ||
    w === "purchase_orders" ||
    w === "stock_adjustments" ||
    w === "inventory_counts"
  );
}

/** Discreet table footer: where rows come from. */
export function dataOriginLabel(
  resource: string,
): "Loyverse + Local" | "Solo Local" | "Solo Loyverse" {
  if (
    resource === "gastos" ||
    resource === "socios" ||
    resource === "nomina" ||
    resource === "nomina_fija" ||
    resource === "gastos_personal"
  ) {
    return "Solo Local";
  }
  if (resource === "empleados") return "Loyverse + Local";
  if (
    resource === "productos" ||
    resource === "categorias" ||
    resource === "clientes" ||
    resource === "proveedores" ||
    resource === "descuentos" ||
    resource === "modificadores" ||
    resource === "impuestos" ||
    resource === "dispositivos_pos" ||
    resource === "ordenes_compra" ||
    resource === "ajustes_stock" ||
    resource === "recuentos"
  ) {
    return "Loyverse + Local";
  }
  return "Solo Loyverse";
}

export function newLocalExternalId(prefix = "local"): string {
  return `${prefix}_${cryptoRandomId()}`;
}

function cryptoRandomId(): string {
  // Browser + Node: prefer Web Crypto when present.
  if (typeof globalThis.crypto?.randomUUID === "function") {
    return globalThis.crypto.randomUUID().replace(/-/g, "").slice(0, 16);
  }
  return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
}

export function fieldsForWritable(writable: string): EditField[] {
  switch (writable) {
    case "items":
      return [
        { key: "name", label: "Nombre", required: true, maxLength: 64 },
        { key: "description", label: "Descripción", type: "textarea" },
        {
          key: "categoryExternalId",
          label: "Categoría",
          type: "select",
          hint: "Nombres desde el mirror; se guarda el ID Loyverse",
          options: [], // filled at runtime from mirrored categories
        },
        { key: "trackStock", label: "Controlar stock", type: "checkbox" },
        { key: "sku", label: "SKU (producto simple)" },
        { key: "barcode", label: "Código de barras" },
        { key: "price", label: "Precio", type: "number" },
        { key: "cost", label: "Costo", type: "number" },
        { key: "option1Name", label: "Nombre opción 1" },
        { key: "option2Name", label: "Nombre opción 2" },
        { key: "option3Name", label: "Nombre opción 3" },
      ];
    case "categories":
      return [
        { key: "name", label: "Nombre", required: true },
        { key: "color", label: "Color" },
      ];
    case "customers":
      return [
        { key: "name", label: "Nombre", required: true, maxLength: 64 },
        { key: "email", label: "Email", maxLength: 100 },
        { key: "phoneNumber", label: "Teléfono", maxLength: 15 },
        { key: "address", label: "Dirección", maxLength: 192 },
        { key: "city", label: "Ciudad", maxLength: 64 },
        { key: "region", label: "Región / estado", maxLength: 64 },
        { key: "postalCode", label: "Código postal", maxLength: 20 },
        {
          key: "countryCode",
          label: "País (ISO)",
          hint: "Código ISO 3166-1-alpha-2 (ej. VE, US)",
          maxLength: 2,
        },
        { key: "customerCode", label: "Código de cliente", maxLength: 40 },
        { key: "note", label: "Nota", type: "textarea", maxLength: 255 },
        {
          key: "totalPoints",
          label: "Puntos",
          type: "number",
          hint: "Saldo de puntos (API oficial total_points)",
        },
        {
          key: "totalVisits",
          label: "Visitas (solo lectura)",
          type: "number",
          readOnly: true,
        },
        {
          key: "totalSpent",
          label: "Gasto total (solo lectura)",
          type: "number",
          readOnly: true,
        },
        {
          key: "firstVisit",
          label: "Primera visita (solo lectura)",
          readOnly: true,
        },
        {
          key: "lastVisit",
          label: "Última visita (solo lectura)",
          readOnly: true,
        },
      ];
    case "suppliers":
      return [
        { key: "name", label: "Nombre", required: true, maxLength: 64 },
        { key: "contact", label: "Contacto", maxLength: 64 },
        { key: "email", label: "Email", maxLength: 100 },
        { key: "phoneNumber", label: "Teléfono", maxLength: 15 },
        { key: "website", label: "Sitio web" },
        { key: "address1", label: "Dirección 1", maxLength: 192 },
        { key: "address2", label: "Dirección 2", maxLength: 192 },
        { key: "city", label: "Ciudad", maxLength: 64 },
        { key: "region", label: "Región / estado", maxLength: 64 },
        { key: "postalCode", label: "Código postal", maxLength: 20 },
        {
          key: "countryCode",
          label: "País (ISO)",
          hint: "Código ISO 3166-1-alpha-2 (ej. VE, US)",
          maxLength: 2,
        },
        { key: "note", label: "Nota", type: "textarea", maxLength: 500 },
      ];
    case "discounts":
      return [
        { key: "name", label: "Nombre", required: true, maxLength: 64 },
        {
          key: "type",
          label: "Tipo",
          type: "select",
          required: true,
          options: [
            { value: "FIXED_PERCENT", label: "Porcentaje fijo" },
            { value: "FIXED_AMOUNT", label: "Monto fijo" },
            { value: "VARIABLE_PERCENT", label: "Porcentaje variable" },
            { value: "VARIABLE_AMOUNT", label: "Monto variable" },
            { value: "DISCOUNT_BY_POINTS", label: "Por puntos" },
          ],
        },
        {
          key: "discountPercent",
          label: "Porcentaje",
          type: "number",
          hint: "Solo FIXED_PERCENT (0.01–100)",
        },
        {
          key: "discountAmount",
          label: "Monto",
          type: "number",
          hint: "Solo FIXED_AMOUNT",
        },
        {
          key: "restrictedAccess",
          label: "Acceso restringido (PIN en POS)",
          type: "checkbox",
        },
        {
          key: "storeExternalIds",
          label: "Tiendas",
          type: "multiselect",
          hint: "Vacío = disponible en todas las tiendas (API oficial)",
          options: [], // filled at runtime from mirrored stores
        },
      ];
    case "modifiers":
      return [{ key: "name", label: "Nombre", required: true }];
    case "taxes":
      return [
        { key: "name", label: "Nombre", required: true },
        { key: "type", label: "Tipo" },
        { key: "rate", label: "Tasa", type: "number", required: true },
      ];
    case "pos_devices":
      return [
        { key: "name", label: "Nombre", required: true },
        {
          key: "storeExternalId",
          label: "Tienda",
          type: "select",
          hint: "Nombres desde el mirror; se guarda el ID Loyverse",
          options: [], // filled at runtime from mirrored stores
        },
      ];
    default:
      return [];
  }
}

function numOrNull(v: string): number | null {
  const t = v.trim();
  if (!t) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

export function validateSimpleDraft(
  writable: string,
  draft: SimpleDraft,
): string[] {
  const errors: string[] = [];
  const fields = fieldsForWritable(writable);
  for (const f of fields) {
    if (f.readOnly || !f.required) continue;
    const val = draft[f.key];
    if (f.type === "checkbox") continue;
    if (val == null || String(val).trim() === "") {
      errors.push(`${f.label} es obligatorio.`);
    }
  }
  if (writable === "customers") {
    const points = String(draft.totalPoints ?? "").trim();
    if (points && Number.isNaN(numOrNull(points))) {
      errors.push("Puntos debe ser un número.");
    }
    const cc = String(draft.countryCode ?? "").trim();
    if (cc && !/^[A-Za-z]{2}$/.test(cc)) {
      errors.push("País (ISO) debe ser un código de 2 letras.");
    }
  }
  if (writable === "suppliers") {
    const cc = String(draft.countryCode ?? "").trim();
    if (cc && !/^[A-Za-z]{2}$/.test(cc)) {
      errors.push("País (ISO) debe ser un código de 2 letras.");
    }
  }
  if (writable === "discounts") {
    const type = String(draft.type ?? "");
    if (type === "FIXED_PERCENT") {
      const p = numOrNull(String(draft.discountPercent ?? ""));
      if (p == null || Number.isNaN(p)) {
        errors.push("Porcentaje es obligatorio para descuentos FIXED_PERCENT.");
      } else if (p < 0.01 || p > 100) {
        errors.push("Porcentaje debe estar entre 0.01 y 100.");
      }
    }
    if (type === "FIXED_AMOUNT") {
      const a = numOrNull(String(draft.discountAmount ?? ""));
      if (a == null || Number.isNaN(a)) {
        errors.push("Monto es obligatorio para descuentos FIXED_AMOUNT.");
      } else if (a < 0.01 || a > 999999.99) {
        errors.push("Monto debe estar entre 0.01 y 999999.99.");
      }
    }
  }
  if (writable === "taxes") {
    const rate = numOrNull(String(draft.rate ?? ""));
    if (rate == null || Number.isNaN(rate)) {
      errors.push("Tasa debe ser un número válido.");
    }
  }
  for (const f of fields.filter((x) => x.type === "number")) {
    const raw = String(draft[f.key] ?? "").trim();
    if (!raw) continue;
    if (Number.isNaN(numOrNull(raw))) {
      errors.push(`${f.label} debe ser un número.`);
    }
  }
  return errors;
}

export function validateProductDraft(draft: ProductDraft): string[] {
  const errors: string[] = [];
  if (!draft.name.trim()) errors.push("Nombre es obligatorio.");
  if (draft.name.trim().length > 64) {
    errors.push("Nombre no puede superar 64 caracteres.");
  }
  const price = numOrNull(draft.price);
  if (draft.price.trim() && Number.isNaN(price)) {
    errors.push("Precio del producto debe ser un número.");
  }
  const cost = numOrNull(draft.cost);
  if (draft.cost.trim() && Number.isNaN(cost)) {
    errors.push("Costo del producto debe ser un número.");
  }
  for (const [i, v] of draft.variants.entries()) {
    const label = v.name.trim() || v.sku.trim() || `Variante ${i + 1}`;
    if (v.sku.trim() && v.sku.trim().length > 40) {
      errors.push(`${label}: SKU máximo 40 caracteres.`);
    }
    if (v.price.trim() && Number.isNaN(numOrNull(v.price))) {
      errors.push(`${label}: precio inválido.`);
    }
    if (v.cost.trim() && Number.isNaN(numOrNull(v.cost))) {
      errors.push(`${label}: costo inválido.`);
    }
    for (const inv of v.inventory) {
      if (inv.inStock.trim() && Number.isNaN(numOrNull(inv.inStock))) {
        errors.push(
          `${label} / ${inv.storeName || inv.storeExternalId}: stock inválido.`,
        );
      }
    }
  }
  return errors;
}

export function toLoyversePayload(
  writable: string,
  draft: SimpleDraft,
): Record<string, unknown> {
  const id = String(draft.externalId ?? "");
  switch (writable) {
    case "categories":
      return {
        ...(id ? { id } : {}),
        name: String(draft.name ?? "").trim(),
        color: String(draft.color ?? "").trim() || null,
      };
    case "customers": {
      const points = numOrNull(String(draft.totalPoints ?? ""));
      return {
        ...(id ? { id } : {}),
        name: String(draft.name ?? "").trim(),
        email: String(draft.email ?? "").trim() || null,
        phone_number: String(draft.phoneNumber ?? "").trim() || null,
        address: String(draft.address ?? "").trim() || null,
        city: String(draft.city ?? "").trim() || null,
        region: String(draft.region ?? "").trim() || null,
        postal_code: String(draft.postalCode ?? "").trim() || null,
        country_code: String(draft.countryCode ?? "").trim().toUpperCase() || null,
        customer_code: String(draft.customerCode ?? "").trim() || null,
        note: String(draft.note ?? "").trim() || null,
        ...(points != null && !Number.isNaN(points)
          ? { total_points: points }
          : {}),
      };
    }
    case "suppliers":
      return {
        ...(id ? { id } : {}),
        name: String(draft.name ?? "").trim(),
        contact: String(draft.contact ?? "").trim() || null,
        email: String(draft.email ?? "").trim() || null,
        phone_number: String(draft.phoneNumber ?? "").trim() || null,
        website: String(draft.website ?? "").trim() || null,
        address_1: String(draft.address1 ?? "").trim() || null,
        address_2: String(draft.address2 ?? "").trim() || null,
        city: String(draft.city ?? "").trim() || null,
        region: String(draft.region ?? "").trim() || null,
        postal_code: String(draft.postalCode ?? "").trim() || null,
        country_code:
          String(draft.countryCode ?? "").trim().toUpperCase() || null,
        note: String(draft.note ?? "").trim() || null,
      };
    case "discounts": {
      const type = String(draft.type || "FIXED_PERCENT");
      const payload: Record<string, unknown> = {
        ...(id ? { id } : {}),
        name: String(draft.name ?? "").trim(),
        type,
        restricted_access: Boolean(draft.restrictedAccess),
      };
      const pct = numOrNull(String(draft.discountPercent ?? ""));
      const amt = numOrNull(String(draft.discountAmount ?? ""));
      if (type === "FIXED_PERCENT" && pct != null && !Number.isNaN(pct)) {
        payload.discount_percent = pct;
      }
      if (type === "FIXED_AMOUNT" && amt != null && !Number.isNaN(amt)) {
        payload.discount_amount = amt;
      }
      const storesRaw = String(draft.storeExternalIds ?? "").trim();
      if (storesRaw) {
        payload.stores = storesRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      } else {
        payload.stores = [];
      }
      return payload;
    }
    case "modifiers":
      return {
        ...(id ? { id } : {}),
        name: String(draft.name ?? "").trim(),
      };
    case "taxes":
      return {
        ...(id ? { id } : {}),
        name: String(draft.name ?? "").trim(),
        type: String(draft.type ?? "").trim() || null,
        rate: numOrNull(String(draft.rate ?? "")),
      };
    case "pos_devices":
      return {
        ...(id ? { id } : {}),
        name: String(draft.name ?? "").trim(),
        store_id: String(draft.storeExternalId ?? "").trim() || null,
      };
    default:
      return id ? { id } : {};
  }
}

/** Official POST /items body (variants nested). */
export function toLoyverseItemPayload(
  draft: ProductDraft,
): Record<string, unknown> {
  const variants =
    draft.variants.length > 0
      ? draft.variants.map((v) => {
          const price = numOrNull(v.price);
          const cost = numOrNull(v.cost);
          const row: Record<string, unknown> = {
            variant_id: v.externalId || undefined,
            ...(draft.externalId ? { item_id: draft.externalId } : {}),
            sku: v.sku.trim() || undefined,
            barcode: v.barcode.trim() || undefined,
            option1_value: v.option1Value.trim() || undefined,
            option2_value: v.option2Value.trim() || undefined,
            option3_value: v.option3Value.trim() || undefined,
            default_pricing_type:
              price != null && !Number.isNaN(price) ? "FIXED" : "VARIABLE",
          };
          if (price != null && !Number.isNaN(price)) {
            row.default_price = price;
          }
          if (cost != null && !Number.isNaN(cost)) {
            row.cost = cost;
          }
          return row;
        })
      : [
          {
            sku: draft.sku.trim() || undefined,
            barcode: draft.barcode.trim() || undefined,
            default_pricing_type:
              draft.price.trim() && !Number.isNaN(numOrNull(draft.price))
                ? "FIXED"
                : "VARIABLE",
            default_price: numOrNull(draft.price) ?? undefined,
            cost: numOrNull(draft.cost) ?? undefined,
          },
        ];

  return {
    ...(draft.externalId ? { id: draft.externalId } : {}),
    item_name: draft.name.trim(),
    description: draft.description.trim() || null,
    category_id: draft.categoryExternalId.trim() || null,
    track_stock: Boolean(draft.trackStock),
    option1_name: draft.option1Name.trim() || null,
    option2_name: draft.option2Name.trim() || null,
    option3_name: draft.option3Name.trim() || null,
    variants,
  };
}

/** Official POST /inventory batch body. */
export function toLoyverseInventoryPayload(
  draft: ProductDraft,
): { inventory_levels: { variant_id: string; store_id: string; stock_after: number }[] } {
  const levels: {
    variant_id: string;
    store_id: string;
    stock_after: number;
  }[] = [];
  for (const v of draft.variants) {
    if (!v.externalId) continue;
    for (const inv of v.inventory) {
      if (!inv.storeExternalId) continue;
      const stock = numOrNull(inv.inStock);
      if (stock == null || Number.isNaN(stock)) continue;
      levels.push({
        variant_id: v.externalId,
        store_id: inv.storeExternalId,
        stock_after: stock,
      });
    }
  }
  return { inventory_levels: levels };
}

export function productDraftFromRow(
  row: Record<string, unknown>,
): ProductDraft {
  const editVariants = Array.isArray(row.editVariants)
    ? row.editVariants
    : Array.isArray(row.variants)
      ? row.variants
      : [];

  const variants: VariantDraft[] = editVariants
    .filter((v): v is Record<string, unknown> => Boolean(v && typeof v === "object"))
    .map((v) => {
      const invRaw = Array.isArray(v.inventory) ? v.inventory : [];
      return {
        externalId: String(v.externalId ?? ""),
        name: String(v.name ?? ""),
        sku: v.sku == null ? "" : String(v.sku),
        barcode: v.barcode == null ? "" : String(v.barcode),
        price: v.price == null ? "" : String(v.price),
        cost: v.cost == null ? "" : String(v.cost),
        option1Value: v.option1Value == null ? "" : String(v.option1Value),
        option2Value: v.option2Value == null ? "" : String(v.option2Value),
        option3Value: v.option3Value == null ? "" : String(v.option3Value),
        inventory: invRaw
          .filter(
            (level): level is Record<string, unknown> =>
              Boolean(level && typeof level === "object"),
          )
          .map((level) => ({
            storeExternalId: String(level.storeExternalId ?? ""),
            storeName: String(level.storeName ?? level.storeExternalId ?? ""),
            inStock:
              level.inStock == null || level.inStock === ""
                ? ""
                : String(level.inStock),
          })),
      };
    });

  // Sole-default: promote inventoryByStore onto the only variant if needed.
  if (
    variants.length === 1 &&
    variants[0]!.inventory.length === 0 &&
    Array.isArray(row.inventoryByStore)
  ) {
    variants[0]!.inventory = (row.inventoryByStore as Record<string, unknown>[])
      .filter((level) => level && typeof level === "object")
      .map((level) => ({
        storeExternalId: String(level.storeExternalId ?? ""),
        storeName: String(level.storeName ?? level.storeExternalId ?? ""),
        inStock:
          level.inStock == null || level.inStock === ""
            ? ""
            : String(level.inStock),
      }));
  }

  return {
    externalId: String(row.externalId ?? ""),
    name: String(row.name ?? ""),
    description: String(row.description ?? "")
      .replace(/<[^>]+>/g, " ")
      .replace(/\s+/g, " ")
      .trim(),
    categoryExternalId: String(
      row.categoryExternalId ?? row.categoryId ?? "",
    ),
    trackStock: Boolean(row.trackStock),
    sku: row.sku == null ? "" : String(row.sku),
    barcode: row.barcode == null ? "" : String(row.barcode),
    price: row.price == null ? "" : String(row.price),
    cost: row.cost == null ? "" : String(row.cost),
    option1Name: row.option1Name == null ? "" : String(row.option1Name),
    option2Name: row.option2Name == null ? "" : String(row.option2Name),
    option3Name: row.option3Name == null ? "" : String(row.option3Name),
    variants,
  };
}

export function simpleDraftFromRow(
  writable: string,
  row: Record<string, unknown>,
): SimpleDraft {
  const draft: SimpleDraft = {
    externalId: String(row.externalId ?? ""),
  };
  for (const f of fieldsForWritable(writable)) {
    const val = row[f.key];
    if (f.type === "checkbox") {
      draft[f.key] = Boolean(val);
    } else if (f.type === "multiselect") {
      if (Array.isArray(val)) {
        draft[f.key] = val.map(String).filter(Boolean).join(",");
      } else if (typeof val === "string") {
        draft[f.key] = val;
      } else {
        draft[f.key] = "";
      }
    } else if (f.key === "description") {
      draft[f.key] = String(val ?? "")
        .replace(/<[^>]+>/g, " ")
        .replace(/\s+/g, " ")
        .trim();
    } else if (val instanceof Date) {
      draft[f.key] = val.toISOString();
    } else if (
      typeof val === "string" &&
      (f.key === "firstVisit" || f.key === "lastVisit") &&
      val
    ) {
      draft[f.key] = val;
    } else {
      draft[f.key] = val == null ? "" : String(val);
    }
  }
  return draft;
}
