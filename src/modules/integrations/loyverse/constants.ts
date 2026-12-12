/**
 * Official Loyverse API constants only.
 * Source: https://developer.loyverse.com/docs/API-Reference__v1.0.yaml
 * Do not invent endpoints.
 */

export const LOYVERSE_API_BASE = "https://api.loyverse.com/v1.0";
export const LOYVERSE_AUTHORIZE_URL = "https://api.loyverse.com/oauth/authorize";
export const LOYVERSE_TOKEN_URL = "https://api.loyverse.com/oauth/token";

/** Documented REST paths used by the connector (relative to LOYVERSE_API_BASE). */
export const LOYVERSE_PATHS = {
  merchant: "/merchant/",
  stores: "/stores",
  items: "/items",
  itemImage: (itemId: string) => `/items/${itemId}/image` as const,
  variants: "/variants",
  categories: "/categories",
  inventory: "/inventory",
  receipts: "/receipts",
  receiptRefund: (receiptNumber: string) =>
    `/receipts/${receiptNumber}/refund` as const,
  customers: "/customers",
  employees: "/employees",
  suppliers: "/suppliers",
  paymentTypes: "/payment_types",
  posDevices: "/pos_devices",
  shifts: "/shifts",
  taxes: "/taxes",
  discounts: "/discounts",
  modifiers: "/modifiers",
  webhooks: "/webhooks/",
} as const;

/** Resources that support POST create/update on the collection path (official). */
export const LOYVERSE_WRITABLE_COLLECTIONS = [
  "categories",
  "customers",
  "discounts",
  "items",
  "modifiers",
  "suppliers",
  "taxes",
  "variants",
  "inventory",
  "pos_devices",
  "receipts",
  "webhooks",
] as const;

/** Resources that support DELETE /{resource}/{id} (official soft-delete). */
export const LOYVERSE_DELETABLE = [
  "categories",
  "customers",
  "discounts",
  "items",
  "modifiers",
  "suppliers",
  "taxes",
  "variants",
  "pos_devices",
  "webhooks",
] as const;

/** Rate limit from official docs: 300 requests / 300 seconds / account. */
export const LOYVERSE_RATE_LIMIT = {
  maxRequests: 300,
  windowSeconds: 300,
} as const;

export const LOYVERSE_WEBHOOK_EVENTS = [
  "inventory_levels.update",
  "items.update",
  "customers.update",
  "receipts.update",
  "shifts.create",
] as const;
