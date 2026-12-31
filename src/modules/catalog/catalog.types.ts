import type { Logger } from "pino";
import type { Env } from "@/config/env";
import type { ProductBadge } from "@/contract/types";
import type { IdentityModule } from "@/modules/identity/identity.module";
import type { Db } from "@/shared/db/prisma";
import type { ProductStatus } from "./domain/catalog.entity";

export interface CatalogDeps {
  db: Db;
  identity: Pick<IdentityModule, "authenticate" | "requireStaff">;
  env: Pick<Env, "CLOUDINARY_CLOUD_NAME" | "CLOUDINARY_API_KEY" | "CLOUDINARY_API_SECRET" | "IMAGE_HOSTS">;
  logger: Logger;
}

/** What checkout needs to price and show one line. `unitPrice` is the variant price, or the product price when the variant has none. */
export interface PurchasableVariant {
  variantId: string;
  productId: string;
  slug: string;
  productName: string;
  variantLabel: string;
  sku: string;
  imageUrl: string | null;
  unitPrice: number;
  /** Price before a discount. Only given when the variant sells at the product price. */
  compareAtPrice: number | null;
}

export interface CategoryView {
  id: string;
  slug: string;
  name: string;
  position: number;
  active: boolean;
}

export interface PublicCategoryView {
  slug: string;
  name: string;
}

export interface StaffVariantView {
  id: string;
  sku: string;
  label: string;
  /** Own price, or null when the variant uses the product price. */
  price: number | null;
  /** What the customer pays. */
  effectivePrice: number;
  position: number;
  active: boolean;
}

export interface StaffProductView {
  id: string;
  slug: string;
  name: string;
  descriptor: string;
  description: string;
  category: { id: string; slug: string; name: string };
  status: ProductStatus;
  /** Statuses this product may move to next. */
  nextStatuses: ProductStatus[];
  price: number;
  compareAtPrice: number | null;
  cost: number;
  badges: ProductBadge[];
  images: { url: string; alt: string }[];
  variants: StaffVariantView[];
  publishedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** What the storefront may know. No cost, no SKU, no status, no inactive variant. */
export interface PublicProductView {
  id: string;
  slug: string;
  name: string;
  descriptor: string;
  description: string;
  category: PublicCategoryView;
  price: number;
  compareAtPrice: number | null;
  badges: ProductBadge[];
  images: { url: string; alt: string }[];
  variants: { id: string; label: string; price: number }[];
  publishedAt: string;
}

export interface ProductChanges {
  slug?: string;
  name?: string;
  descriptor?: string;
  description?: string;
  categoryId?: string;
  price?: number;
  compareAtPrice?: number | null;
  cost?: number;
  badges?: ProductBadge[];
  status?: ProductStatus;
  publishedAt?: Date | null;
  images?: { url: string; alt: string }[];
}
