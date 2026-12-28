import { z } from "zod";
import { pageQuerySchema } from "@/shared/pagination/pagination";
import { PRODUCT_BADGES, PRODUCT_STATUSES } from "./domain/catalog.entity";

const MAX_AMOUNT = 100_000_000;
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/, "Lettres minuscules, chiffres et tirets seulement.").max(80);
const amount = z.number().int().min(1).max(MAX_AMOUNT);
const sku = z.string().trim().toUpperCase().regex(/^[A-Z0-9][A-Z0-9._-]{1,39}$/, "2 à 40 caractères : lettres, chiffres, point, tiret ou souligné.");
const text = (max: number) => z.string().trim().max(max);
const image = z.strictObject({ url: z.url({ protocol: /^https$/ }).max(500), alt: text(120).default("") });
const badges = z.array(z.enum(PRODUCT_BADGES)).max(PRODUCT_BADGES.length).refine((list) => new Set(list).size === list.length, "Badges en double.");
const atLeastOne = (body: object) => Object.keys(body).length > 0;
const NOTHING = { message: "Indiquez au moins une modification." };

/* Categories ------------------------------------------------------------------------------------------- */

const categoryFields = { name: z.string().trim().min(2).max(60), slug, position: z.number().int().min(0).max(999), active: z.boolean() };

export const createCategoryBody = z.strictObject({ name: categoryFields.name, slug: categoryFields.slug.optional(), position: categoryFields.position.default(0), active: categoryFields.active.default(true) });
export const updateCategoryBody = z.strictObject(categoryFields).partial().refine(atLeastOne, NOTHING);
export const idParams = z.object({ id: z.uuid() });

/* Products --------------------------------------------------------------------------------------------- */

const variantInput = z.strictObject({ sku, label: z.string().trim().min(1).max(60).default("Standard"), price: amount.nullable().default(null) });

export const createProductBody = z.strictObject({
  name: z.string().trim().min(2).max(120),
  slug: slug.optional(),
  descriptor: text(120).default(""),
  description: text(4000).default(""),
  categoryId: z.uuid(),
  price: amount,
  compareAtPrice: amount.nullable().default(null),
  cost: z.number().int().min(0).max(MAX_AMOUNT).default(0),
  badges: badges.default([]),
  images: z.array(image).max(8).default([]),
  variants: z.array(variantInput).min(1).max(30),
});

export const updateProductBody = z
  .strictObject({
    name: z.string().trim().min(2).max(120),
    slug,
    descriptor: text(120),
    description: text(4000),
    categoryId: z.uuid(),
    price: amount,
    compareAtPrice: amount.nullable(),
    cost: z.number().int().min(0).max(MAX_AMOUNT),
    badges,
    /** The whole list, in display order: the first one is the cover. */
    images: z.array(image).max(8),
  })
  .partial()
  .refine(atLeastOne, NOTHING);

export const changeStatusBody = z.strictObject({ status: z.enum(PRODUCT_STATUSES) });
export const createVariantBody = variantInput;
export const updateVariantBody = z
  .strictObject({ label: z.string().trim().min(1).max(60), price: amount.nullable(), position: z.number().int().min(0).max(999), active: z.boolean() })
  .partial()
  .refine(atLeastOne, NOTHING);
export const variantParams = z.object({ id: z.uuid(), variantId: z.uuid() });
export const productSlugParams = z.object({ slug: slug });

const search = z.string().trim().min(1).max(80).optional();

export const staffProductsQuery = pageQuerySchema.extend({
  status: z.enum(PRODUCT_STATUSES).optional(),
  categoryId: z.uuid().optional(),
  q: search,
  sort: z.string().optional(),
});

export const publicProductsQuery = pageQuerySchema.extend({
  /** Category slug. */
  category: slug.optional(),
  q: search,
  sort: z.string().optional(),
});

export type CreateCategoryInput = z.infer<typeof createCategoryBody>;
export type UpdateCategoryInput = z.infer<typeof updateCategoryBody>;
export type CreateProductInput = z.infer<typeof createProductBody>;
export type UpdateProductInput = z.infer<typeof updateProductBody>;
export type CreateVariantInput = z.infer<typeof createVariantBody>;
export type UpdateVariantInput = z.infer<typeof updateVariantBody>;
export type StaffProductsQuery = z.infer<typeof staffProductsQuery>;
export type PublicProductsQuery = z.infer<typeof publicProductsQuery>;

/* Output ----------------------------------------------------------------------------------------------- */

const imageView = z.object({ url: z.string(), alt: z.string() });

export const categoryViewSchema = z.object({ id: z.uuid(), slug: z.string(), name: z.string(), position: z.number(), active: z.boolean() });
export const publicCategorySchema = z.object({ slug: z.string(), name: z.string() });

export const staffProductSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  descriptor: z.string(),
  description: z.string(),
  category: z.object({ id: z.uuid(), slug: z.string(), name: z.string() }),
  status: z.enum(PRODUCT_STATUSES),
  nextStatuses: z.array(z.enum(PRODUCT_STATUSES)),
  price: z.number(),
  compareAtPrice: z.number().nullable(),
  cost: z.number(),
  badges: z.array(z.enum(PRODUCT_BADGES)),
  images: z.array(imageView),
  variants: z.array(z.object({ id: z.uuid(), sku: z.string(), label: z.string(), price: z.number().nullable(), effectivePrice: z.number(), position: z.number(), active: z.boolean() })),
  publishedAt: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const publicProductSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  descriptor: z.string(),
  description: z.string(),
  category: publicCategorySchema,
  price: z.number(),
  compareAtPrice: z.number().nullable(),
  badges: z.array(z.enum(PRODUCT_BADGES)),
  images: z.array(imageView),
  variants: z.array(z.object({ id: z.uuid(), label: z.string(), price: z.number() })),
  publishedAt: z.string(),
});
