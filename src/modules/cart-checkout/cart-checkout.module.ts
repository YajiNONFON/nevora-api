import type { Router } from "express";
import { CartCheckoutController } from "./cart-checkout.controller";
import { cartCheckoutRoutes } from "./cart-checkout.routes";
import { CartCheckoutService } from "./cart-checkout.service";
import type { CartCheckoutDeps } from "./cart-checkout.types";

export interface CartCheckoutModule {
  router: Router;
  /** Orders (M07) call `service.prepare(lines)` before reserving stock and writing the order. */
  service: CartCheckoutService;
}

export function createCartCheckoutModule(deps: CartCheckoutDeps): CartCheckoutModule {
  const service = new CartCheckoutService(deps);
  return { router: cartCheckoutRoutes(new CartCheckoutController(service)), service };
}
