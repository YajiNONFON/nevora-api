import type { Product, Variant } from "./catalog.entity";
import { CompareAtPriceError, DuplicateSkuError, ImageHostError, NotPublishableError } from "./catalog.errors";

/** "Sérum éclat 30 ml" becomes "serum-eclat-30-ml": lower case, no accents, letters, digits and hyphens. */
export function slugify(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/œ/g, "oe")
    .replace(/æ/g, "ae")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80)
    .replace(/-+$/g, "");
}

/** First free slug: `base`, then `base-2`, `base-3`… `taken` holds the slugs already in use. */
export function nextFreeSlug(base: string, taken: ReadonlySet<string>): string {
  const root = base || "produit";
  if (!taken.has(root)) return root;
  for (let n = 2; ; n += 1) {
    const candidate = `${root}-${n}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** A crossed-out price only makes sense above the selling price. */
export function assertPricing(price: number, compareAtPrice: number | null): void {
  if (compareAtPrice !== null && compareAtPrice <= price) throw new CompareAtPriceError();
}

export function assertSkusDistinct(skus: readonly string[]): void {
  const seen = new Set<string>();
  for (const sku of skus) {
    if (seen.has(sku)) throw new DuplicateSkuError(sku);
    seen.add(sku);
  }
}

export interface ImageSources {
  /** The shop's Cloudinary cloud: images must live under `https://res.cloudinary.com/<cloudName>/`. */
  cloudName?: string | undefined;
  /** Other hosts allowed as they are (another CDN). */
  extraHosts: readonly string[];
}

export const CLOUDINARY_DELIVERY_HOST = "res.cloudinary.com";

/**
 * Photos must come from the shop's own Cloudinary account (or a listed CDN), so a product page never loads
 * pictures, trackers or scripts from an arbitrary site, nor from someone else's Cloudinary account.
 * With nothing configured any https address is accepted (tests only).
 */
export function assertImageSources(urls: readonly string[], sources: ImageSources): void {
  if (!sources.cloudName && sources.extraHosts.length === 0) return;
  urls.forEach((raw, index) => {
    let url: URL;
    try {
      url = new URL(raw);
    } catch {
      throw new ImageHostError(index);
    }
    const ownCloudinary = Boolean(sources.cloudName) && url.hostname === CLOUDINARY_DELIVERY_HOST && url.pathname.startsWith(`/${sources.cloudName}/`);
    const listedHost = sources.extraHosts.includes(url.hostname);
    if (url.protocol !== "https:" || url.username || url.password || !(ownCloudinary || listedHost)) throw new ImageHostError(index);
  });
}

/** What stops a product from being on sale. Empty means it can be published (or stay published). */
export function publishProblems(product: Pick<Product, "images" | "variants" | "category">): string[] {
  const problems: string[] = [];
  if (product.images.length === 0) problems.push("Ajoutez au moins une photo.");
  if (!product.variants.some((variant: Variant) => variant.active)) problems.push("Il faut au moins une variante active.");
  if (!product.category.active) problems.push("La catégorie est désactivée.");
  return problems;
}

export function assertPublishable(product: Pick<Product, "images" | "variants" | "category">): void {
  const problems = publishProblems(product);
  if (problems.length > 0) throw new NotPublishableError(problems);
}
