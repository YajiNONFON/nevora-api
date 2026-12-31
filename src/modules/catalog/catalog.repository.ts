import type { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/shared/db/prisma";
import { isUniqueViolation } from "@/modules/identity/identity.repository";
import type { Category, Product, ProductStatus } from "./domain/catalog.entity";
import type { ProductChanges, PurchasableVariant } from "./catalog.types";

const productInclude = {
  category: true,
  images: { orderBy: { position: "asc" } },
  variants: { orderBy: [{ position: "asc" }, { createdAt: "asc" }] },
} satisfies Prisma.ProductInclude;

type ProductRow = Prisma.ProductGetPayload<{ include: typeof productInclude }>;

const toProduct = (row: ProductRow): Product => ({
  id: row.id,
  slug: row.slug,
  name: row.name,
  descriptor: row.descriptor,
  description: row.description,
  category: { id: row.category.id, slug: row.category.slug, name: row.category.name, position: row.category.position, active: row.category.active },
  status: row.status,
  price: row.price,
  compareAtPrice: row.compareAtPrice,
  cost: row.cost,
  badges: row.badges,
  publishedAt: row.publishedAt,
  images: row.images.map(({ url, alt }) => ({ url, alt })),
  variants: row.variants.map(({ id, sku, label, price, position, active }) => ({ id, sku, label, price, position, active })),
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

export interface ProductFilter {
  /** Only products on sale, in an active category (the storefront). */
  onSale?: boolean;
  status?: ProductStatus;
  categoryId?: string;
  categorySlug?: string;
  q?: string;
}

export type ProductSortField = "createdAt" | "updatedAt" | "name" | "price" | "publishedAt";

export interface NewProduct {
  slug: string;
  name: string;
  descriptor: string;
  description: string;
  categoryId: string;
  price: number;
  compareAtPrice: number | null;
  cost: number;
  badges: Product["badges"];
  images: { url: string; alt: string }[];
  variants: { sku: string; label: string; price: number | null }[];
}

export interface ProductTransaction {
  load(): Promise<Product | null>;
  findCategory(id: string): Promise<Category | null>;
  slugTaken(slug: string): Promise<boolean>;
  save(changes: ProductChanges): Promise<Product>;
  addVariant(input: { sku: string; label: string; price: number | null }): Promise<Product>;
  updateVariant(variantId: string, data: { label?: string; price?: number | null; position?: number; active?: boolean }): Promise<Product | null>;
  skusTaken(skus: string[]): Promise<string[]>;
}

const where = (filter: ProductFilter): Prisma.ProductWhereInput => ({
  ...(filter.onSale ? { status: "active" as const, category: { active: true } } : {}),
  ...(filter.status ? { status: filter.status } : {}),
  ...(filter.categoryId ? { categoryId: filter.categoryId } : {}),
  ...(filter.categorySlug ? { category: { slug: filter.categorySlug, ...(filter.onSale ? { active: true } : {}) } } : {}),
  ...(filter.q ? { OR: [{ name: { contains: filter.q, mode: "insensitive" as const } }, { descriptor: { contains: filter.q, mode: "insensitive" as const } }] } : {}),
});

/** Persistence only. Which changes are allowed is decided by the domain rules, in the service. */
export class CatalogRepository {
  constructor(private readonly db: Db) {}

  /** Variants a customer can buy right now: active variant of an active product in an active category. Others are left out. */
  async findPurchasable(variantIds: string[]): Promise<PurchasableVariant[]> {
    const rows = await this.db.productVariant.findMany({
      where: { id: { in: variantIds }, active: true, product: { status: "active", category: { active: true } } },
      include: { product: { include: { images: { orderBy: { position: "asc" }, take: 1 } } } },
    });
    return rows.map((row) => ({
      variantId: row.id,
      productId: row.productId,
      slug: row.product.slug,
      productName: row.product.name,
      variantLabel: row.label,
      sku: row.sku,
      imageUrl: row.product.images[0]?.url ?? null,
      unitPrice: row.price ?? row.product.price,
      compareAtPrice: row.price === null ? row.product.compareAtPrice : null,
    }));
  }

  /* Categories */

  listCategories(onlyActive: boolean): Promise<Category[]> {
    return this.db.category.findMany({ where: onlyActive ? { active: true } : {}, orderBy: [{ position: "asc" }, { name: "asc" }] });
  }

  findCategory(id: string): Promise<Category | null> {
    return this.db.category.findUnique({ where: { id } });
  }

  async categorySlugsStartingWith(base: string): Promise<Set<string>> {
    const rows = await this.db.category.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } });
    return new Set(rows.map((row) => row.slug));
  }

  slugOfCategoryTaken(slug: string, exceptId?: string): Promise<boolean> {
    return this.db.category.count({ where: { slug, ...(exceptId ? { id: { not: exceptId } } : {}) } }).then((n) => n > 0);
  }

  createCategory(data: { slug: string; name: string; position: number; active: boolean }): Promise<Category> {
    return this.db.category.create({ data });
  }

  updateCategory(id: string, data: { slug?: string; name?: string; position?: number; active?: boolean }): Promise<Category> {
    return this.db.category.update({ where: { id }, data });
  }

  deleteCategory(id: string): Promise<unknown> {
    return this.db.category.delete({ where: { id } });
  }

  countProductsInCategory(categoryId: string, status?: ProductStatus): Promise<number> {
    return this.db.product.count({ where: { categoryId, ...(status ? { status } : {}) } });
  }

  /** Locks the category and runs `work`, so "no active product" cannot change while the category is being deactivated. */
  inCategoryLock<T>(id: string, work: (tx: { find(): Promise<Category | null>; countProducts(status?: ProductStatus): Promise<number>; update(data: { slug?: string; name?: string; position?: number; active?: boolean }): Promise<Category>; remove(): Promise<void> }) => Promise<T>): Promise<T> {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "categories" WHERE "id" = ${id}::uuid FOR UPDATE`;
      return work({
        find: () => tx.category.findUnique({ where: { id } }),
        countProducts: (status) => tx.product.count({ where: { categoryId: id, ...(status ? { status } : {}) } }),
        update: (data) => tx.category.update({ where: { id }, data }),
        remove: async () => void (await tx.category.delete({ where: { id } })),
      });
    });
  }

  /* Products */

  async findProduct(id: string): Promise<Product | null> {
    const row = await this.db.product.findUnique({ where: { id }, include: productInclude });
    return row ? toProduct(row) : null;
  }

  async findOnSaleBySlug(slug: string): Promise<Product | null> {
    const row = await this.db.product.findFirst({ where: { slug, ...where({ onSale: true }) }, include: productInclude });
    return row ? toProduct(row) : null;
  }

  async productSlugsStartingWith(base: string): Promise<Set<string>> {
    const rows = await this.db.product.findMany({ where: { slug: { startsWith: base } }, select: { slug: true } });
    return new Set(rows.map((row) => row.slug));
  }

  async skusTaken(skus: string[]): Promise<string[]> {
    const rows = await this.db.productVariant.findMany({ where: { sku: { in: skus } }, select: { sku: true } });
    return rows.map((row) => row.sku);
  }

  async list(filter: ProductFilter, sort: { field: ProductSortField; direction: "asc" | "desc" }, skip: number, take: number): Promise<{ items: Product[]; total: number }> {
    const condition = where(filter);
    // Only publishedAt can be empty (drafts): put those last. The other fields take a plain direction.
    const direction = sort.field === "publishedAt" ? { sort: sort.direction, nulls: "last" as const } : sort.direction;
    const orderBy: Prisma.ProductOrderByWithRelationInput[] = [{ [sort.field]: direction } as Prisma.ProductOrderByWithRelationInput, { id: "asc" }];
    const [rows, total] = await this.db.$transaction([
      this.db.product.findMany({ where: condition, orderBy, skip, take, include: productInclude }),
      this.db.product.count({ where: condition }),
    ]);
    return { items: rows.map(toProduct), total };
  }

  async create(input: NewProduct): Promise<Product> {
    const { images, variants, ...fields } = input;
    const row = await this.db.product.create({
      data: {
        ...fields,
        images: { create: images.map((image, position) => ({ ...image, position })) },
        variants: { create: variants.map((variant, position) => ({ ...variant, position })) },
      },
      include: productInclude,
    });
    return toProduct(row);
  }

  /** Runs `work` with the product row locked: two edits of the same product never overwrite each other. */
  inProductLock<T>(id: string, work: (tx: ProductTransaction) => Promise<T>): Promise<T> {
    return this.db.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "products" WHERE "id" = ${id}::uuid FOR UPDATE`;
      // Keep the product's category from being deactivated or deleted while this change is decided.
      await tx.$queryRaw`SELECT "id" FROM "categories" WHERE "id" = (SELECT "categoryId" FROM "products" WHERE "id" = ${id}::uuid) FOR SHARE`;
      const reload = async (): Promise<Product> => toProduct(await tx.product.findUniqueOrThrow({ where: { id }, include: productInclude }));
      return work({
        load: async () => {
          const row = await tx.product.findUnique({ where: { id }, include: productInclude });
          return row ? toProduct(row) : null;
        },
        findCategory: async (categoryId) => {
          await tx.$queryRaw`SELECT "id" FROM "categories" WHERE "id" = ${categoryId}::uuid FOR SHARE`;
          return tx.category.findUnique({ where: { id: categoryId } });
        },
        slugTaken: async (slug) => (await tx.product.count({ where: { slug, id: { not: id } } })) > 0,
        skusTaken: async (skus) => (await tx.productVariant.findMany({ where: { sku: { in: skus } }, select: { sku: true } })).map((row) => row.sku),
        save: async ({ images, ...fields }) => {
          await tx.product.update({ where: { id }, data: fields });
          if (images) {
            await tx.productImage.deleteMany({ where: { productId: id } });
            await tx.productImage.createMany({ data: images.map((image, position) => ({ productId: id, ...image, position })) });
          }
          return reload();
        },
        addVariant: async (input) => {
          const position = await tx.productVariant.count({ where: { productId: id } });
          await tx.productVariant.create({ data: { ...input, productId: id, position } });
          return reload();
        },
        updateVariant: async (variantId, data) => {
          const { count } = await tx.productVariant.updateMany({ where: { id: variantId, productId: id }, data });
          return count === 1 ? reload() : null;
        },
      });
    });
  }
}

export { isUniqueViolation };
