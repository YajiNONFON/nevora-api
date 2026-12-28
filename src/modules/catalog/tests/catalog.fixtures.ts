import type { Product } from "../domain/catalog.entity";

export const CLOUD_NAME = "demo-shop";
export const image = (n = 1) => ({ url: `https://res.cloudinary.com/${CLOUD_NAME}/image/upload/v1/nevora/products/${n}.jpg`, alt: `Photo ${n}` });

const category = { id: "00000000-0000-4000-8000-0000000000c1", slug: "visage", name: "Soins visage", position: 0, active: true };

/** A complete product that can be put on sale. Tests change what they need. */
export const sampleProduct = (overrides: Partial<Product> = {}): Product => ({
  id: "00000000-0000-4000-8000-0000000000a1",
  slug: "serum-eclat",
  name: "Sérum éclat",
  descriptor: "Sérum éclat 30 ml",
  description: "",
  category,
  status: "draft",
  price: 12_000,
  compareAtPrice: null,
  cost: 6_000,
  badges: [],
  publishedAt: null,
  images: [image()],
  variants: [{ id: "00000000-0000-4000-8000-0000000000b1", sku: "SER-001", label: "Standard", price: null, position: 0, active: true }],
  createdAt: new Date("2026-12-28T08:00:00Z"),
  updatedAt: new Date("2026-12-28T08:00:00Z"),
  ...overrides,
});

export const newProductBody = (categoryId: string, overrides: Record<string, unknown> = {}) => ({
  name: "Sérum éclat",
  descriptor: "Sérum éclat 30 ml",
  categoryId,
  price: 12_000,
  cost: 6_000,
  images: [image(1)],
  variants: [{ sku: "ser-001" }],
  ...overrides,
});
