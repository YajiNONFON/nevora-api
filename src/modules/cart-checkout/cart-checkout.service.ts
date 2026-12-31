import { CartNotOrderableError } from "./domain/cart.errors";
import type { CartLineInput, PricedCart } from "./domain/cart.entity";
import { priceCart } from "./domain/cart.rules";
import type { CartCheckoutDeps } from "./cart-checkout.types";

/**
 * Validates and prices a cart from the server's own data (catalogue prices, real stock).
 * `quote` always answers, with the problems listed. `prepare` is what order creation calls: it refuses a cart that has any.
 */
export class CartCheckoutService {
  constructor(private readonly deps: Pick<CartCheckoutDeps, "catalog" | "inventory">) {}

  async quote(lines: readonly CartLineInput[]): Promise<PricedCart> {
    const variantIds = [...new Set(lines.map((line) => line.variantId))];
    const [sellable, available] = await Promise.all([this.deps.catalog.purchasableVariants(variantIds), this.deps.inventory.availableQuantities(variantIds)]);
    return priceCart(lines, new Map(sellable.map((variant) => [variant.variantId, variant])), available);
  }

  async prepare(lines: readonly CartLineInput[]): Promise<PricedCart> {
    const cart = await this.quote(lines);
    if (!cart.orderable) throw new CartNotOrderableError(cart);
    return cart;
  }
}
