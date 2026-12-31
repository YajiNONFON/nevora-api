import type { Logger } from "pino";
import { ValidationError } from "@/shared/errors";
import { pageMeta, parseSort, toSkipTake, type PageMeta } from "@/shared/pagination/pagination";
import type { StaffMember } from "@/modules/identity/domain/staff.entity";
import { assertImageSources, assertPricing, assertPublishable, assertSkusDistinct, nextFreeSlug, slugify } from "./domain/catalog.rules";
import type { Category, Product } from "./domain/catalog.entity";
import type { ImageSources } from "./domain/catalog.rules";
import type { UploadSignature, UploadSigner } from "./catalog.uploads";
import {
  CategoryHasActiveProductsError,
  CategoryHasProductsError,
  CategoryNotFoundError,
  ProductNotFoundError,
  SkuTakenError,
  UploadsNotConfiguredError,
  SlugTakenError,
  VariantNotFoundError,
} from "./domain/catalog.errors";
import { assertTransition } from "./domain/product.state-machine";
import type {
  CreateCategoryInput,
  CreateProductInput,
  CreateVariantInput,
  PublicProductsQuery,
  StaffProductsQuery,
  UpdateCategoryInput,
  UpdateProductInput,
  UpdateVariantInput,
} from "./catalog.dto";
import { toCategoryView, toPublicCategoryView, toPublicProductView, toStaffProductView } from "./catalog.mappers";
import { isUniqueViolation, type CatalogRepository } from "./catalog.repository";
import type { CategoryView, ProductChanges, PublicCategoryView, PublicProductView, PurchasableVariant, StaffProductView } from "./catalog.types";
import type { ProductStatus } from "./domain/catalog.entity";

const STAFF_SORTS = ["createdAt", "updatedAt", "name", "price"] as const;
const PUBLIC_SORTS = ["publishedAt", "name", "price"] as const;
const MAX_VARIANTS = 30;
/** Each round at least one of the people creating the same name at once wins, so this covers a burst of eight. */
const SLUG_RETRIES = 8;

export interface CatalogOptions {
  /** Where product photos may come from. Nothing configured allows any https address (tests). */
  imageSources: ImageSources;
  /** Signs direct uploads to Cloudinary. Null when no API key and secret are set. */
  uploads: UploadSigner | null;
  logger: Logger;
}

/** Use cases. Rules live in `domain/`; this class orders the steps and owns the transactions. */
export class CatalogService {
  constructor(
    private readonly repo: CatalogRepository,
    private readonly options: CatalogOptions,
  ) {}

  /* Categories ----------------------------------------------------------------------------------------- */

  async listCategories(): Promise<CategoryView[]> {
    return (await this.repo.listCategories(false)).map(toCategoryView);
  }

  async listPublicCategories(): Promise<PublicCategoryView[]> {
    return (await this.repo.listCategories(true)).map(toPublicCategoryView);
  }

  async createCategory(input: CreateCategoryInput): Promise<CategoryView> {
    for (let attempt = 1; ; attempt += 1) {
      let slug = input.slug;
      if (slug) {
        if (await this.repo.slugOfCategoryTaken(slug)) throw new SlugTakenError();
      } else {
        const base = slugify(input.name);
        slug = nextFreeSlug(base, await this.repo.categorySlugsStartingWith(base || "categorie"));
      }
      try {
        return toCategoryView(await this.repo.createCategory({ slug, name: input.name, position: input.position, active: input.active }));
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        if (input.slug || attempt >= SLUG_RETRIES) throw new SlugTakenError();
      }
    }
  }

  async updateCategory(id: string, patch: UpdateCategoryInput): Promise<CategoryView> {
    try {
      return await this.repo.inCategoryLock(id, async (tx) => {
        const current = await tx.find();
        if (!current) throw new CategoryNotFoundError();
        if (patch.slug && patch.slug !== current.slug && (await this.repo.slugOfCategoryTaken(patch.slug, id))) throw new SlugTakenError();
        if (patch.active === false && current.active && (await tx.countProducts("active")) > 0) throw new CategoryHasActiveProductsError();
        return toCategoryView(await tx.update(patch));
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw new SlugTakenError();
      throw error;
    }
  }

  async deleteCategory(id: string): Promise<void> {
    await this.repo.inCategoryLock(id, async (tx) => {
      if (!(await tx.find())) throw new CategoryNotFoundError();
      if ((await tx.countProducts()) > 0) throw new CategoryHasProductsError();
      await tx.remove();
    });
  }

  /* Photos --------------------------------------------------------------------------------------------- */

  /** What the browser needs to send a photo straight to Cloudinary. The secret never leaves the server. */
  createUploadSignature(): UploadSignature {
    if (!this.options.uploads) throw new UploadsNotConfiguredError();
    return this.options.uploads.sign();
  }

  /* Products: reading ---------------------------------------------------------------------------------- */

  async listProducts(query: StaffProductsQuery): Promise<{ items: StaffProductView[]; meta: PageMeta }> {
    const sort = parseSort(query.sort, STAFF_SORTS, { field: "createdAt", direction: "desc" });
    const { skip, take } = toSkipTake(query);
    const { items, total } = await this.repo.list(
      { ...(query.status ? { status: query.status } : {}), ...(query.categoryId ? { categoryId: query.categoryId } : {}), ...(query.q ? { q: query.q } : {}) },
      sort,
      skip,
      take,
    );
    return { items: items.map(toStaffProductView), meta: pageMeta(query.page, query.limit, total) };
  }

  async getProduct(id: string): Promise<StaffProductView> {
    const product = await this.repo.findProduct(id);
    if (!product) throw new ProductNotFoundError();
    return toStaffProductView(product);
  }

  async listPublicProducts(query: PublicProductsQuery): Promise<{ items: PublicProductView[]; meta: PageMeta }> {
    const sort = parseSort(query.sort, PUBLIC_SORTS, { field: "publishedAt", direction: "desc" });
    const { skip, take } = toSkipTake(query);
    const { items, total } = await this.repo.list(
      { onSale: true, ...(query.category ? { categorySlug: query.category } : {}), ...(query.q ? { q: query.q } : {}) },
      sort,
      skip,
      take,
    );
    return { items: items.map(toPublicProductView), meta: pageMeta(query.page, query.limit, total) };
  }

  /** For checkout and orders: the variants that can be bought now, priced by the server. Unknown or unsellable ids are absent. */
  async purchasableVariants(variantIds: string[]): Promise<PurchasableVariant[]> {
    return variantIds.length === 0 ? [] : this.repo.findPurchasable([...new Set(variantIds)]);
  }

  async getPublicProduct(slug: string): Promise<PublicProductView> {
    const product = await this.repo.findOnSaleBySlug(slug);
    if (!product) throw new ProductNotFoundError();
    return toPublicProductView(product);
  }

  /* Products: writing ---------------------------------------------------------------------------------- */

  async createProduct(input: CreateProductInput, actor: StaffMember): Promise<StaffProductView> {
    const category = await this.repo.findCategory(input.categoryId);
    if (!category) throw new CategoryNotFoundError();
    assertPricing(input.price, input.compareAtPrice);
    assertSkusDistinct(input.variants.map((variant) => variant.sku));
    assertImageSources(input.images.map((image) => image.url), this.options.imageSources);

    for (let attempt = 1; ; attempt += 1) {
      const taken = await this.repo.skusTaken(input.variants.map((variant) => variant.sku));
      if (taken.length > 0) throw new SkuTakenError(taken);
      let slug = input.slug;
      if (slug) {
        if ((await this.repo.productSlugsStartingWith(slug)).has(slug)) throw new SlugTakenError();
      } else {
        const base = slugify(input.name);
        slug = nextFreeSlug(base, await this.repo.productSlugsStartingWith(base || "produit"));
      }
      try {
        const product = await this.repo.create({
          slug,
          name: input.name,
          descriptor: input.descriptor,
          description: input.description,
          categoryId: category.id,
          price: input.price,
          compareAtPrice: input.compareAtPrice,
          cost: input.cost,
          badges: input.badges,
          images: input.images,
          variants: input.variants,
        });
        this.options.logger.info({ staffId: actor.id, productId: product.id }, "product created");
        return toStaffProductView(product);
      } catch (error) {
        // Two people created the same product name at once: take the next free slug. A SKU taken in between is caught on the next pass.
        if (!isUniqueViolation(error) || attempt >= SLUG_RETRIES) throw error;
      }
    }
  }

  async updateProduct(id: string, patch: UpdateProductInput, actor: StaffMember): Promise<StaffProductView> {
    if (patch.images) assertImageSources(patch.images.map((image) => image.url), this.options.imageSources);
    const result = await this.repo.inProductLock(id, async (tx) => {
      const current = await tx.load();
      if (!current) throw new ProductNotFoundError();

      let category: Category = current.category;
      if (patch.categoryId && patch.categoryId !== current.category.id) {
        const found = await tx.findCategory(patch.categoryId);
        if (!found) throw new CategoryNotFoundError();
        category = found;
      }
      if (patch.slug && patch.slug !== current.slug && (await tx.slugTaken(patch.slug))) throw new SlugTakenError();

      const price = patch.price ?? current.price;
      const compareAtPrice = patch.compareAtPrice === undefined ? current.compareAtPrice : patch.compareAtPrice;
      assertPricing(price, compareAtPrice);

      const images = patch.images ?? current.images;
      if (current.status === "active") assertPublishable({ images, variants: current.variants, category });

      const { categoryId: _categoryId, ...fields } = patch;
      const changes: ProductChanges = { ...fields, ...(patch.categoryId ? { categoryId: category.id } : {}) };
      return { before: current, after: await tx.save(changes) };
    });
    if (result.before.price !== result.after.price || result.before.cost !== result.after.cost) {
      this.options.logger.info({ staffId: actor.id, productId: id, price: [result.before.price, result.after.price], cost: [result.before.cost, result.after.cost] }, "product price changed");
    }
    return toStaffProductView(result.after);
  }

  async changeStatus(id: string, to: ProductStatus, actor: StaffMember): Promise<StaffProductView> {
    const product = await this.repo.inProductLock(id, async (tx) => {
      const current = await tx.load();
      if (!current) throw new ProductNotFoundError();
      assertTransition(current.status, to);
      if (to === "active") assertPublishable(current);
      return tx.save({ status: to, ...(to === "active" && !current.publishedAt ? { publishedAt: new Date() } : {}) });
    });
    this.options.logger.info({ staffId: actor.id, productId: id, status: to }, "product status changed");
    return toStaffProductView(product);
  }

  async addVariant(id: string, input: CreateVariantInput): Promise<StaffProductView> {
    try {
      return toStaffProductView(
        await this.repo.inProductLock(id, async (tx) => {
          const current = await tx.load();
          if (!current) throw new ProductNotFoundError();
          if (current.variants.length >= MAX_VARIANTS) throw new ValidationError({ variants: `Un produit ne peut pas avoir plus de ${MAX_VARIANTS} variantes.` });
          const taken = await tx.skusTaken([input.sku]);
          if (taken.length > 0) throw new SkuTakenError(taken);
          return tx.addVariant(input);
        }),
      );
    } catch (error) {
      if (isUniqueViolation(error)) throw new SkuTakenError([input.sku]);
      throw error;
    }
  }

  async updateVariant(id: string, variantId: string, patch: UpdateVariantInput): Promise<StaffProductView> {
    return toStaffProductView(
      await this.repo.inProductLock(id, async (tx) => {
        const current = await tx.load();
        if (!current) throw new ProductNotFoundError();
        if (!current.variants.some((variant) => variant.id === variantId)) throw new VariantNotFoundError();
        const variants = current.variants.map((variant) => (variant.id === variantId ? { ...variant, ...(patch.active === undefined ? {} : { active: patch.active }) } : variant));
        // A product on sale keeps at least one variant on sale.
        if (current.status === "active") assertPublishable({ images: current.images, variants, category: current.category });
        const updated = await tx.updateVariant(variantId, patch);
        if (!updated) throw new VariantNotFoundError();
        return updated;
      }),
    );
  }
}

export type { Product };
