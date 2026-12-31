import type { SellableVariant } from "../domain/cart.entity";

export const V1 = "00000000-0000-4000-8000-000000000011";
export const V2 = "00000000-0000-4000-8000-000000000012";

export const sellable = (overrides: Partial<SellableVariant> = {}): SellableVariant => ({
  variantId: V1,
  productId: "00000000-0000-4000-8000-0000000000a1",
  slug: "serum-eclat",
  productName: "Sérum éclat",
  variantLabel: "30 ml",
  sku: "SER-30",
  imageUrl: null,
  unitPrice: 5_000,
  compareAtPrice: null,
  ...overrides,
});

export const catalogueOf = (...list: SellableVariant[]): Map<string, SellableVariant> => new Map(list.map((entry) => [entry.variantId, entry]));
