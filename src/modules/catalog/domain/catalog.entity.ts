import type { ProductBadge } from "@/contract/types";

export type ProductStatus = "draft" | "active" | "archived";
export const PRODUCT_STATUSES: readonly ProductStatus[] = ["draft", "active", "archived"];
export const PRODUCT_BADGES: readonly ProductBadge[] = ["bestseller", "new", "promo", "preorder"];

export interface Category {
  id: string;
  slug: string;
  name: string;
  position: number;
  active: boolean;
}

export interface Variant {
  id: string;
  /** Unique in the installation, upper case. Never changes once created: stock and orders refer to it. */
  sku: string;
  label: string;
  /** Own selling price in integer XOF, or null to use the product price. */
  price: number | null;
  position: number;
  active: boolean;
}

export interface ProductImage {
  url: string;
  alt: string;
}

/** A product with everything that is sold, shown or priced with it. */
export interface Product {
  id: string;
  slug: string;
  name: string;
  descriptor: string;
  description: string;
  category: Category;
  status: ProductStatus;
  /** Selling price, integer XOF. */
  price: number;
  /** Price before a discount, integer XOF; higher than `price` when set. */
  compareAtPrice: number | null;
  /** Landed unit cost, integer XOF. Private. */
  cost: number;
  badges: ProductBadge[];
  /** First time the product went on sale. */
  publishedAt: Date | null;
  images: ProductImage[];
  variants: Variant[];
  createdAt: Date;
  updatedAt: Date;
}

/** Price a customer pays for a variant: its own price, or the product's. */
export const variantPrice = (product: Pick<Product, "price">, variant: Pick<Variant, "price">): number => variant.price ?? product.price;
