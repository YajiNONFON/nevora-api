import type { Request, Response } from "express";
import { ok } from "@/shared/http/response";
import { rejectIfHoneypotFilled } from "@/shared/http/honeypot";
import { toQuoteView } from "./cart-checkout.mappers";
import type { QuoteBody } from "./cart-checkout.dto";
import type { CartCheckoutService } from "./cart-checkout.service";

/** HTTP only: read the request, call the service, shape the response. */
export class CartCheckoutController {
  constructor(private readonly service: CartCheckoutService) {}

  quote = async (req: Request, res: Response): Promise<void> => {
    const body = req.validated.body as QuoteBody;
    rejectIfHoneypotFilled(body.company);
    const cart = await this.service.quote(body.lines);
    res.set("Cache-Control", "no-store");
    res.json(ok(toQuoteView(cart)));
  };
}
