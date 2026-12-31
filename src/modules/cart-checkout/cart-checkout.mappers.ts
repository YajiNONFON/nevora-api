import type { PricedCart } from "./domain/cart.entity";
import type { CartQuoteView } from "./cart-checkout.types";

export const toQuoteView = (cart: PricedCart): CartQuoteView => ({
  lines: cart.lines.map((line) => ({
    variantId: line.variantId,
    quantity: line.quantity,
    productId: line.item?.productId ?? null,
    slug: line.item?.slug ?? null,
    name: line.item?.productName ?? null,
    variantLabel: line.item?.variantLabel ?? null,
    sku: line.item?.sku ?? null,
    imageUrl: line.item?.imageUrl ?? null,
    unitPrice: line.item?.unitPrice ?? null,
    compareAtPrice: line.item?.compareAtPrice ?? null,
    lineTotal: line.lineTotal,
    issues: line.issues,
  })),
  totals: cart.totals,
  orderable: cart.orderable,
});
