import type { Category, Product } from "./domain/catalog.entity";
import { variantPrice } from "./domain/catalog.entity";
import { nextStatuses } from "./domain/product.state-machine";
import type { CategoryView, PublicCategoryView, PublicProductView, StaffProductView } from "./catalog.types";

export const toCategoryView = (c: Category): CategoryView => ({ id: c.id, slug: c.slug, name: c.name, position: c.position, active: c.active });

export const toPublicCategoryView = (c: Category): PublicCategoryView => ({ slug: c.slug, name: c.name });

export const toStaffProductView = (p: Product): StaffProductView => ({
  id: p.id,
  slug: p.slug,
  name: p.name,
  descriptor: p.descriptor,
  description: p.description,
  category: { id: p.category.id, slug: p.category.slug, name: p.category.name },
  status: p.status,
  nextStatuses: [...nextStatuses(p.status)],
  price: p.price,
  compareAtPrice: p.compareAtPrice,
  cost: p.cost,
  badges: [...p.badges],
  images: p.images.map(({ url, alt }) => ({ url, alt })),
  variants: p.variants.map((v) => ({ id: v.id, sku: v.sku, label: v.label, price: v.price, effectivePrice: variantPrice(p, v), position: v.position, active: v.active })),
  publishedAt: p.publishedAt ? p.publishedAt.toISOString() : null,
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
});

/** Built field by field on purpose: a new private column can never leak to the storefront by accident. */
export const toPublicProductView = (p: Product): PublicProductView => ({
  id: p.id,
  slug: p.slug,
  name: p.name,
  descriptor: p.descriptor,
  description: p.description,
  category: toPublicCategoryView(p.category),
  price: p.price,
  compareAtPrice: p.compareAtPrice,
  badges: [...p.badges],
  images: p.images.map(({ url, alt }) => ({ url, alt })),
  variants: p.variants.filter((v) => v.active).map((v) => ({ id: v.id, label: v.label, price: variantPrice(p, v) })),
  publishedAt: (p.publishedAt ?? p.createdAt).toISOString(),
});
