import { MAX_LINE_QUANTITY, type CartIssue, type CartLineInput, type PricedCart, type PricedLine, type SellableVariant } from "./cart.entity";

/** The same variant twice becomes one line (quantities add up). The order of first appearance is kept. */
export function mergeLines(lines: readonly CartLineInput[]): CartLineInput[] {
  const merged = new Map<string, CartLineInput>();
  for (const line of lines) {
    const known = merged.get(line.variantId);
    if (known) known.quantity += line.quantity;
    else merged.set(line.variantId, { ...line });
  }
  return [...merged.values()];
}

function issuesOf(line: CartLineInput, item: SellableVariant | undefined, available: number): CartIssue[] {
  if (!item) return [{ code: "unavailable", message: "Cet article n’est plus disponible." }];
  const issues: CartIssue[] = [];
  if (line.quantity > MAX_LINE_QUANTITY) issues.push({ code: "max_quantity", message: `Vous pouvez commander jusqu’à ${MAX_LINE_QUANTITY} unités de cet article.` });
  if (available <= 0) issues.push({ code: "out_of_stock", message: "Cet article est en rupture de stock.", available: 0 });
  else if (line.quantity > available) issues.push({ code: "not_enough_stock", message: `Il ne reste que ${available} unité(s) de cet article.`, available });
  if (line.expectedUnitPrice !== undefined && line.expectedUnitPrice !== item.unitPrice) {
    issues.push({ code: "price_changed", message: "Le prix de cet article a changé.", unitPrice: item.unitPrice });
  }
  return issues;
}

/**
 * Prices a cart from what the server knows. The browser's prices are never trusted: they are only compared, to tell
 * the customer when something changed. Pure function: catalogue and stock are passed in.
 */
export function priceCart(lines: readonly CartLineInput[], catalogue: ReadonlyMap<string, SellableVariant>, available: ReadonlyMap<string, number>): PricedCart {
  const priced: PricedLine[] = mergeLines(lines).map((line) => {
    const item = catalogue.get(line.variantId);
    return {
      variantId: line.variantId,
      quantity: line.quantity,
      item: item ?? null,
      lineTotal: item ? item.unitPrice * line.quantity : 0,
      issues: issuesOf(line, item, available.get(line.variantId) ?? 0),
    };
  });
  const subtotal = priced.reduce((sum, line) => sum + line.lineTotal, 0);
  const itemCount = priced.reduce((sum, line) => sum + (line.item ? line.quantity : 0), 0);
  return { lines: priced, totals: { itemCount, subtotal, total: subtotal }, orderable: priced.every((line) => line.issues.length === 0) };
}
