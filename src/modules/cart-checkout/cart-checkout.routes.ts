import { Router } from "express";
import { validate } from "@/shared/http/middleware";
import type { CartCheckoutController } from "./cart-checkout.controller";
import { quoteBody } from "./cart-checkout.dto";

/** Public: a guest can check the cart before giving any information. */
export function cartCheckoutRoutes(c: CartCheckoutController): Router {
  const router = Router();
  router.post("/checkout/quote", validate({ body: quoteBody }), c.quote);
  return router;
}
