import { z } from "zod";
import { HONEYPOT_FIELD } from "@/shared/http/honeypot";
import { MAX_LINES } from "./domain/cart.entity";

/** No upper bound on quantity here: an excessive one is reported as a cart issue, not as a broken request. */
const line = z.strictObject({
  variantId: z.uuid(),
  quantity: z.number().int().min(1).max(10_000),
  expectedUnitPrice: z.number().int().min(0).max(100_000_000).optional(),
});

export const quoteBody = z.strictObject({
  lines: z.array(line).min(1, "Le panier est vide.").max(MAX_LINES, `Un panier contient au plus ${MAX_LINES} articles.`),
  [HONEYPOT_FIELD]: z.string().max(200).optional(),
});

export type QuoteBody = z.infer<typeof quoteBody>;
