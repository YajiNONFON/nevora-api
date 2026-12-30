import { z } from "zod";
import { pageQuerySchema } from "@/shared/pagination/pagination";
import { MOVEMENT_TYPES } from "./domain/inventory.entity";

const MAX_UNITS = 1_000_000;
const quantity = z.number().int().min(1).max(MAX_UNITS);
const note = z.string().trim().max(200);
const requiredNote = z.string().trim().min(3, "Expliquez la raison en quelques mots.").max(200);

export const variantParams = z.object({ variantId: z.uuid() });

/** What a person can record by hand. Sales and reservations come from orders, never from this form. */
export const movementBody = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("entry"), quantity, reason: note.default("") }),
  z.strictObject({ type: z.literal("return"), quantity, reason: note.default("") }),
  z.strictObject({ type: z.literal("loss"), quantity, reason: requiredNote }),
  /** The quantity counted on the shelf: the system works out the difference. */
  z.strictObject({ type: z.literal("adjustment"), newQuantity: z.number().int().min(0).max(MAX_UNITS), reason: requiredNote }),
]);

export const thresholdBody = z.strictObject({ threshold: z.number().int().min(0).max(100_000) });

export const stockListQuery = pageQuerySchema.extend({
  q: z.string().trim().min(1).max(80).optional(),
  productId: z.uuid().optional(),
  alert: z.enum(["true", "false"]).transform((value) => value === "true").optional(),
});

export const movementsQuery = pageQuerySchema;

export const availabilityQuery = z.object({
  variantIds: z
    .string()
    .transform((value) => value.split(",").map((id) => id.trim()).filter(Boolean))
    .pipe(z.array(z.uuid()).min(1).max(50)),
});

export type MovementInput = z.infer<typeof movementBody>;
export type ThresholdInput = z.infer<typeof thresholdBody>;
export type StockListQuery = z.infer<typeof stockListQuery>;

/* Output ----------------------------------------------------------------------------------------------- */

export const stockItemSchema = z.object({
  variantId: z.uuid(),
  sku: z.string(),
  variantLabel: z.string(),
  productId: z.uuid(),
  productName: z.string(),
  onHand: z.number(),
  reserved: z.number(),
  available: z.number(),
  threshold: z.number(),
  level: z.enum(["out", "low", "ok"]),
});

export const movementSchema = z.object({
  id: z.uuid(),
  type: z.enum(MOVEMENT_TYPES),
  delta: z.number(),
  reservedDelta: z.number(),
  onHandAfter: z.number(),
  reservedAfter: z.number(),
  reason: z.string(),
  reference: z.string().nullable(),
  actor: z.object({ id: z.uuid(), name: z.string() }).nullable(),
  createdAt: z.string(),
});

export const availabilitySchema = z.object({ variantId: z.uuid(), inStock: z.boolean(), available: z.number() });
