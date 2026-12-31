export const MAX_LINES = 50;
export const MAX_LINE_QUANTITY = 100;

/** One line as the browser keeps it in its local cart. `expectedUnitPrice` is the price the customer saw. */
export interface CartLineInput {
  variantId: string;
  quantity: number;
  expectedUnitPrice?: number | undefined;
}

export type CartIssueCode = "unavailable" | "out_of_stock" | "not_enough_stock" | "max_quantity" | "price_changed";

export interface CartIssue {
  code: CartIssueCode;
  message: string;
  /** Units that can still be sold (not_enough_stock). */
  available?: number;
  /** The price now (price_changed). */
  unitPrice?: number;
}

/** What the catalogue says about a variant, reduced to what pricing needs. */
export interface SellableVariant {
  variantId: string;
  productId: string;
  slug: string;
  productName: string;
  variantLabel: string;
  sku: string;
  imageUrl: string | null;
  unitPrice: number;
  compareAtPrice: number | null;
}

export interface PricedLine {
  variantId: string;
  quantity: number;
  /** Null when the variant cannot be bought any more: nothing about it is shown. */
  item: SellableVariant | null;
  lineTotal: number;
  issues: CartIssue[];
}

export interface CartTotals {
  itemCount: number;
  /** Sum of the lines that exist. Delivery fee and discount are added by the delivery and promotions modules. */
  subtotal: number;
  total: number;
}

export interface PricedCart {
  lines: PricedLine[];
  totals: CartTotals;
  /** True when every line can be ordered exactly as shown. */
  orderable: boolean;
}
