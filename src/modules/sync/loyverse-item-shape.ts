/**
 * Loyverse Items always attach SKU/price/cost to a variant — even the
 * single "default" variant with empty option values.
 * @see https://developer.loyverse.com/docs/#tag/Items
 */

export type Optionish = {
  option1Value?: string | null;
  option2Value?: string | null;
  option3Value?: string | null;
};

export function hasVariantOptions(v: Optionish): boolean {
  return Boolean(
    String(v.option1Value ?? "").trim() ||
      String(v.option2Value ?? "").trim() ||
      String(v.option3Value ?? "").trim(),
  );
}

/** True when Loyverse's only variant is the implicit default (not a real sub-SKU). */
export function isSoleDefaultVariantSet(
  variants: Optionish[],
): boolean {
  return variants.length === 1 && !hasVariantOptions(variants[0]!);
}

/** Real selectable variants: multiple rows and/or any option1–3 value. */
export function isRealVariantSet(variants: Optionish[]): boolean {
  return variants.length > 1 || variants.some(hasVariantOptions);
}

export function composeVariantName(
  itemName: string | null | undefined,
  v: Optionish & { sku?: string | null },
): string {
  const parts = [v.option1Value, v.option2Value, v.option3Value]
    .map((p) => String(p ?? "").trim())
    .filter(Boolean);
  if (parts.length) return parts.join(" / ");
  if (v.sku?.trim()) return v.sku.trim();
  return itemName?.trim() || "Variante";
}

export function asStringIdList(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((x) => (x == null ? "" : String(x).trim()))
    .filter(Boolean);
}
