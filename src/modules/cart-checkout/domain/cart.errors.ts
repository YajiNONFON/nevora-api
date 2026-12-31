import { BusinessRuleError } from "@/shared/errors";
import type { PricedCart } from "./cart.entity";

/** The cart cannot become an order as it is: details tell which lines to fix. */
export class CartNotOrderableError extends BusinessRuleError {
  constructor(cart: PricedCart) {
    super("Votre panier a changé : vérifiez les articles signalés avant de commander.", {
      lines: cart.lines.filter((line) => line.issues.length > 0).map((line) => ({ variantId: line.variantId, issues: line.issues })),
    });
  }
}
