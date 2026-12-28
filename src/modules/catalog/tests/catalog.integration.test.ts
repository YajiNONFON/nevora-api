import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { loadEnv } from "@/config/env";
import { createIdentityModule } from "@/modules/identity/identity.module";
import { bearerFor, env as identityEnv, inviteMember, logger, ownerBearer } from "@/modules/identity/tests/identity.fixtures";
import { createDb, type Db } from "@/shared/db/prisma";
import { TEST_DATABASE_URL } from "../../../../tests/support/test-db";
import { createTestKeys, type TestKeys } from "../../../../tests/support/tokens";
import { categoryViewSchema, publicCategorySchema, publicProductSchema, staffProductSchema } from "../catalog.dto";
import { createCatalogModule } from "../catalog.module";
import { CLOUD_NAME, image, newProductBody } from "./catalog.fixtures";

let db: Db;
let keys: TestKeys;
let app: ReturnType<typeof createApp>;
let appWithoutUploads: ReturnType<typeof createApp>;

const MANAGER_EMAIL = "manager@nevora.test";
const PREPARER_EMAIL = "preparer@nevora.test";
const owner = () => ownerBearer(keys);
const manager = () => bearerFor(keys, 2, MANAGER_EMAIL);
const preparer = () => bearerFor(keys, 3, PREPARER_EMAIL);
type Who = () => Promise<string>;

const api = {
  get: async (path: string, who?: Who) => (who ? request(app).get(`/api/v1${path}`).set("Authorization", await who()) : request(app).get(`/api/v1${path}`)),
  post: async (path: string, body: unknown, who: Who = manager) => request(app).post(`/api/v1${path}`).set("Authorization", await who()).send(body as object),
  patch: async (path: string, body: unknown, who: Who = manager) => request(app).patch(`/api/v1${path}`).set("Authorization", await who()).send(body as object),
  del: async (path: string, who: Who = manager) => request(app).delete(`/api/v1${path}`).set("Authorization", await who()),
};

async function makeCategory(name = "Soins visage", extra: Record<string, unknown> = {}) {
  const res = await api.post("/categories", { name, ...extra });
  expect(res.status).toBe(201);
  return res.body.data as { id: string; slug: string };
}

async function makeProduct(categoryId: string, overrides: Record<string, unknown> = {}) {
  const res = await api.post("/products", newProductBody(categoryId, overrides));
  expect(res.status).toBe(201);
  return staffProductSchema.parse(res.body.data);
}

/** A product that is on sale. */
async function makeOnSale(categoryId: string, overrides: Record<string, unknown> = {}) {
  const product = await makeProduct(categoryId, overrides);
  const res = await api.post(`/products/${product.id}/status`, { status: "active" });
  expect(res.status).toBe(200);
  return staffProductSchema.parse(res.body.data);
}

beforeAll(async () => {
  db = createDb(TEST_DATABASE_URL);
  keys = await createTestKeys();
  const identity = createIdentityModule({ db, verify: keys.verify, env: identityEnv, logger });
  const catalogEnv = loadEnv({ NODE_ENV: "test", CLOUDINARY_CLOUD_NAME: CLOUD_NAME, CLOUDINARY_API_KEY: "123456789012345", CLOUDINARY_API_SECRET: "very-secret-value", IMAGE_HOSTS: "cdn.example.com" });
  const catalog = createCatalogModule({ db, identity, env: catalogEnv, logger });
  app = createApp({ env: identityEnv, logger, modules: [identity.router, catalog.router] });
  const unconfigured = createCatalogModule({ db, identity, env: loadEnv({ NODE_ENV: "test" }), logger });
  appWithoutUploads = createApp({ env: identityEnv, logger, modules: [identity.router, unconfigured.router] });
});

beforeEach(async () => {
  await db.product.deleteMany();
  await db.category.deleteMany();
  await db.storeSettings.deleteMany();
  await db.staffUser.deleteMany();
  await inviteMember(app, keys, MANAGER_EMAIL, "MANAGER", "Gestionnaire");
  await inviteMember(app, keys, PREPARER_EMAIL, "PREPARER", "Préparateur");
});

afterAll(async () => {
  await db.$disconnect();
});

describe("access", () => {
  it("keeps catalogue management for people with the catalogue permission", async () => {
    for (const path of ["/categories", "/products"]) {
      expect((await api.get(path)).status).toBe(401);
      expect((await api.get(path, preparer)).status).toBe(403);
      expect((await api.get(path, manager)).status).toBe(200);
      expect((await api.get(path, owner)).status).toBe(200);
    }
    expect((await api.post("/categories", { name: "Corps" }, preparer)).status).toBe(403);
    expect((await api.post("/products/00000000-0000-4000-8000-000000000001/status", { status: "active" }, preparer)).status).toBe(403);
  });
});

describe("photo uploads", () => {
  it("gives the team a signature to send a photo straight to Cloudinary, and nobody else", async () => {
    expect((await request(app).post("/api/v1/uploads/signature")).status).toBe(401);
    expect((await api.post("/uploads/signature", {}, preparer)).status).toBe(403);
    const res = await api.post("/uploads/signature", {}, manager);
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.data).toMatchObject({ cloudName: CLOUD_NAME, apiKey: "123456789012345", folder: "nevora/products", allowedFormats: "jpg,jpeg,png,webp" });
    expect(res.body.data.signature).toMatch(/^[0-9a-f]{40}$/);
    expect(JSON.stringify(res.body)).not.toContain("very-secret-value");
  });

  it("says plainly when Cloudinary is not configured", async () => {
    const res = await request(appWithoutUploads).post("/api/v1/uploads/signature").set("Authorization", await manager());
    expect(res.status).toBe(422);
    expect(res.body.error.message).toContain("Cloudinary");
  });
});

describe("categories", () => {
  it("builds the slug from the name and avoids collisions", async () => {
    const a = await makeCategory("Soins visage");
    const b = await makeCategory("Soins  Visage!");
    const c = await makeCategory("Parfums", { slug: "parfums-femme", position: 3 });
    expect(a.slug).toBe("soins-visage");
    expect(b.slug).toBe("soins-visage-2");
    expect(c.slug).toBe("parfums-femme");
    const list = await api.get("/categories", manager);
    const slugs = list.body.data.map((row: unknown) => categoryViewSchema.parse(row).slug);
    // Ordered by position, then name: "Parfums" was given position 3, so it comes last.
    expect(slugs.at(-1)).toBe("parfums-femme");
    expect([...slugs].sort()).toEqual(["parfums-femme", "soins-visage", "soins-visage-2"]);
  });

  it("refuses a slug already used, a bad slug and unknown fields", async () => {
    await makeCategory("Corps", { slug: "corps" });
    expect((await api.post("/categories", { name: "Autre", slug: "corps" })).status).toBe(409);
    expect((await api.post("/categories", { name: "Autre", slug: "Mauvais Slug" })).status).toBe(400);
    expect((await api.post("/categories", { name: "Autre", color: "red" })).status).toBe(400);
    expect((await api.patch("/categories/00000000-0000-4000-8000-000000000001", {})).status).toBe(400);
    expect((await api.patch("/categories/00000000-0000-4000-8000-000000000001", { name: "Nouveau nom" })).status).toBe(404);
  });

  it("cannot be deactivated while it holds products on sale, nor deleted while it holds any product", async () => {
    const category = await makeCategory();
    const product = await makeOnSale(category.id);
    const refusedOff = await api.patch(`/categories/${category.id}`, { active: false });
    expect(refusedOff.status).toBe(422);
    expect((await api.del(`/categories/${category.id}`)).status).toBe(422);

    await api.post(`/products/${product.id}/status`, { status: "archived" });
    expect((await api.patch(`/categories/${category.id}`, { active: false })).status).toBe(200);
    expect((await api.del(`/categories/${category.id}`)).status).toBe(422); // still holds the archived product

    const empty = await makeCategory("Vide");
    expect((await api.del(`/categories/${empty.id}`)).status).toBe(204);
    expect((await api.del(`/categories/${empty.id}`)).status).toBe(404);
  });
});

describe("creating a product", () => {
  it("starts as a draft with a generated slug, upper-case SKU and the variants in order", async () => {
    const category = await makeCategory();
    const product = await makeProduct(category.id, { variants: [{ sku: "ser-001" }, { sku: "ser-002", label: "50 ml", price: 18_000 }], badges: ["new"] });
    expect(product).toMatchObject({ slug: "serum-eclat", status: "draft", publishedAt: null, badges: ["new"], nextStatuses: ["active", "archived"] });
    expect(product.variants.map((v) => [v.sku, v.label, v.effectivePrice])).toEqual([["SER-001", "Standard", 12_000], ["SER-002", "50 ml", 18_000]]);
    expect(product.images).toEqual([image(1)]);
    const second = await makeProduct(category.id, { variants: [{ sku: "ser-010" }] });
    expect(second.slug).toBe("serum-eclat-2");
  });

  it("checks the category, prices, SKUs, images and the status field", async () => {
    const category = await makeCategory();
    expect((await api.post("/products", newProductBody("00000000-0000-4000-8000-000000000009"))).status).toBe(404);
    expect((await api.post("/products", newProductBody(category.id, { compareAtPrice: 10_000 }))).status).toBe(400);
    expect((await api.post("/products", newProductBody(category.id, { variants: [{ sku: "A-1" }, { sku: "a-1" }] }))).status).toBe(400);
    expect((await api.post("/products", newProductBody(category.id, { images: [{ url: "https://evil.example.org/x.jpg" }] }))).status).toBe(400);
    expect((await api.post("/products", newProductBody(category.id, { images: [{ url: "https://cdn.example.com/x.jpg" }] }))).status).toBe(201);
    expect((await api.post("/products", newProductBody(category.id, { status: "active" }))).status).toBe(400);
    expect((await api.post("/products", newProductBody(category.id, { price: 99.5 }))).status).toBe(400);
  });

  it("refuses an SKU or slug that is already used, and creates nothing", async () => {
    const category = await makeCategory();
    await makeProduct(category.id, { slug: "mon-produit" });
    const sku = await api.post("/products", newProductBody(category.id, { name: "Autre" }));
    expect(sku.status).toBe(409);
    expect(sku.body.error.details.skus).toEqual(["SER-001"]);
    expect((await api.post("/products", newProductBody(category.id, { slug: "mon-produit", variants: [{ sku: "NEW-1" }] }))).status).toBe(409);
    expect(await db.product.count()).toBe(1);
  });

  it("gives distinct slugs to two products created with the same name at the same moment", async () => {
    const category = await makeCategory();
    const results = await Promise.all([1, 2, 3, 4].map((n) => api.post("/products", newProductBody(category.id, { variants: [{ sku: `RACE-${n}` }] }))));
    expect(results.map((r) => r.status)).toEqual([201, 201, 201, 201]);
    expect(new Set(results.map((r) => r.body.data.slug)).size).toBe(4);
  });

  it("lets only one of two simultaneous creations with the same SKU through", async () => {
    const category = await makeCategory();
    const results = await Promise.all([1, 2].map((n) => api.post("/products", newProductBody(category.id, { name: `Produit ${n}` }))));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(await db.productVariant.count()).toBe(1);
  });
});

describe("putting a product on sale", () => {
  it("needs a photo, and says what is missing", async () => {
    const category = await makeCategory();
    const product = await makeProduct(category.id, { images: [] });
    const refused = await api.post(`/products/${product.id}/status`, { status: "active" });
    expect(refused.status).toBe(422);
    expect(refused.body.error.details.problems).toEqual(["Ajoutez au moins une photo."]);
    await api.patch(`/products/${product.id}`, { images: [image(1), image(2)] });
    const ok = await api.post(`/products/${product.id}/status`, { status: "active" });
    expect(ok.status).toBe(200);
    expect(ok.body.data).toMatchObject({ status: "active", nextStatuses: ["draft", "archived"] });
    expect(ok.body.data.publishedAt).not.toBeNull();
  });

  it("follows the state machine and keeps the first publication date", async () => {
    const category = await makeCategory();
    const product = await makeOnSale(category.id);
    const first = product.publishedAt;
    expect((await api.post(`/products/${product.id}/status`, { status: "active" })).status).toBe(422);
    expect((await api.post(`/products/${product.id}/status`, { status: "archived" })).status).toBe(200);
    expect((await api.post(`/products/${product.id}/status`, { status: "active" })).status).toBe(422);
    expect((await api.post(`/products/${product.id}/status`, { status: "draft" })).status).toBe(200);
    const again = await api.post(`/products/${product.id}/status`, { status: "active" });
    expect(again.body.data.publishedAt).toBe(first);
    expect((await api.post(`/products/${product.id}/status`, { status: "sold" })).status).toBe(400);
    expect((await api.post("/products/00000000-0000-4000-8000-000000000001/status", { status: "active" })).status).toBe(404);
  });

  it("does not put a product in a deactivated category on sale", async () => {
    const category = await makeCategory();
    const product = await makeProduct(category.id);
    await api.patch(`/categories/${category.id}`, { active: false });
    const refused = await api.post(`/products/${product.id}/status`, { status: "active" });
    expect(refused.status).toBe(422);
    expect(refused.body.error.details.problems).toEqual(["La catégorie est désactivée."]);
  });

  it("never leaves a category off with a product on sale, even when both happen at the same time", async () => {
    for (let round = 0; round < 4; round += 1) {
      await db.product.deleteMany();
      await db.category.deleteMany();
      const category = await makeCategory(`Race ${round}`);
      const product = await makeProduct(category.id, { variants: [{ sku: `LOCK-${round}` }] });
      await Promise.all([api.patch(`/categories/${category.id}`, { active: false }), api.post(`/products/${product.id}/status`, { status: "active" })]);
      const [cat, prod] = await Promise.all([db.category.findUniqueOrThrow({ where: { id: category.id } }), db.product.findUniqueOrThrow({ where: { id: product.id } })]);
      expect(!cat.active && prod.status === "active").toBe(false);
    }
  });
});

describe("editing a product", () => {
  it("changes only what is sent, replaces the photos in order, and moves it to another category", async () => {
    const category = await makeCategory();
    const other = await makeCategory("Corps");
    const product = await makeProduct(category.id, { images: [image(1), image(2), image(3)] });
    const res = await api.patch(`/products/${product.id}`, { name: "Sérum éclat nouveau", price: 15_000, compareAtPrice: 20_000, images: [image(3), image(1)], categoryId: other.id, cost: 7_000, badges: ["promo"] });
    expect(res.status).toBe(200);
    const view = staffProductSchema.parse(res.body.data);
    expect(view).toMatchObject({ name: "Sérum éclat nouveau", slug: "serum-eclat", price: 15_000, compareAtPrice: 20_000, cost: 7_000, badges: ["promo"], category: { id: other.id } });
    expect(view.images.map((i) => i.alt)).toEqual(["Photo 3", "Photo 1"]);
    expect(view.descriptor).toBe("Sérum éclat 30 ml");
    const cleared = await api.patch(`/products/${product.id}`, { compareAtPrice: null });
    expect(cleared.body.data.compareAtPrice).toBeNull();
  });

  it("checks the combined prices, the slug and the category", async () => {
    const category = await makeCategory();
    const a = await makeProduct(category.id, { compareAtPrice: 15_000 });
    const b = await makeProduct(category.id, { name: "Autre", variants: [{ sku: "OTHER-1" }] });
    expect((await api.patch(`/products/${a.id}`, { price: 16_000 })).status).toBe(400); // would pass the crossed-out price
    expect((await api.patch(`/products/${a.id}`, { slug: b.slug })).status).toBe(409);
    expect((await api.patch(`/products/${a.id}`, { slug: a.slug })).status).toBe(200);
    expect((await api.patch(`/products/${a.id}`, { categoryId: "00000000-0000-4000-8000-000000000009" })).status).toBe(404);
    expect((await api.patch(`/products/${a.id}`, { status: "active" })).status).toBe(400);
    expect((await api.patch("/products/00000000-0000-4000-8000-000000000001", { name: "Nom valide" })).status).toBe(404);
  });

  it("keeps a product on sale publishable: it cannot lose its last photo or move to a deactivated category", async () => {
    const category = await makeCategory();
    const off = await makeCategory("Fermée");
    await api.patch(`/categories/${off.id}`, { active: false });
    const product = await makeOnSale(category.id);
    expect((await api.patch(`/products/${product.id}`, { images: [] })).status).toBe(422);
    expect((await api.patch(`/products/${product.id}`, { categoryId: off.id })).status).toBe(422);
    expect((await api.patch(`/products/${product.id}`, { price: 13_000 })).status).toBe(200);
    // A draft may lose its photos: it is not on sale.
    const draft = await makeProduct(category.id, { name: "Brouillon", variants: [{ sku: "DRAFT-1" }] });
    expect((await api.patch(`/products/${draft.id}`, { images: [] })).status).toBe(200);
  });

  it("does not lose a change when two people edit different fields at the same moment", async () => {
    const category = await makeCategory();
    const product = await makeProduct(category.id);
    const [a, b] = await Promise.all([api.patch(`/products/${product.id}`, { name: "Nom final" }), api.patch(`/products/${product.id}`, { price: 14_000 })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const view = (await api.get(`/products/${product.id}`, manager)).body.data;
    expect(view).toMatchObject({ name: "Nom final", price: 14_000 });
  });
});

describe("variants", () => {
  it("adds a variant, changes its price and switches it off, but never the last active one of a product on sale", async () => {
    const category = await makeCategory();
    const product = await makeOnSale(category.id);
    const added = await api.post(`/products/${product.id}/variants`, { sku: "ser-002", label: "50 ml", price: 18_000 });
    expect(added.status).toBe(201);
    const variants = staffProductSchema.parse(added.body.data).variants;
    expect(variants.map((v) => v.sku)).toEqual(["SER-001", "SER-002"]);

    const [first, second] = variants;
    const priced = await api.patch(`/products/${product.id}/variants/${second!.id}`, { price: 19_000, label: "50 ml (grand)" });
    expect(priced.body.data.variants[1]).toMatchObject({ price: 19_000, effectivePrice: 19_000, label: "50 ml (grand)" });
    expect((await api.patch(`/products/${product.id}/variants/${second!.id}`, { price: null })).body.data.variants[1].effectivePrice).toBe(12_000);

    expect((await api.patch(`/products/${product.id}/variants/${second!.id}`, { active: false })).status).toBe(200);
    const last = await api.patch(`/products/${product.id}/variants/${first!.id}`, { active: false });
    expect(last.status).toBe(422);
    expect((await api.get(`/products/${product.id}`, manager)).body.data.variants[0].active).toBe(true);
  });

  it("refuses a SKU already used and a variant of another product", async () => {
    const category = await makeCategory();
    const a = await makeProduct(category.id);
    const b = await makeProduct(category.id, { name: "Autre", variants: [{ sku: "OTHER-1" }] });
    expect((await api.post(`/products/${a.id}/variants`, { sku: "other-1" })).status).toBe(409);
    expect((await api.patch(`/products/${a.id}/variants/${b.variants[0]!.id}`, { label: "Piraté" })).status).toBe(404);
    expect((await api.patch(`/products/${a.id}/variants/${a.variants[0]!.id}`, { sku: "NEW" })).status).toBe(400);
    expect((await api.get(`/products/${b.id}`, manager)).body.data.variants[0].label).toBe("Standard");
  });
});

describe("listing for the team", () => {
  it("filters by status, category and search, paginates, and sorts on allowed fields only", async () => {
    const visage = await makeCategory("Visage");
    const corps = await makeCategory("Corps");
    await makeOnSale(visage.id, { name: "Crème jour", price: 9_000, variants: [{ sku: "C-1" }] });
    await makeProduct(visage.id, { name: "Crème nuit", price: 11_000, variants: [{ sku: "C-2" }] });
    await makeProduct(corps.id, { name: "Huile corps", descriptor: "Huile sèche", price: 7_000, variants: [{ sku: "H-1" }] });

    const all = await api.get("/products?sort=price", manager);
    expect(all.body.data.map((p: { name: string }) => p.name)).toEqual(["Huile corps", "Crème jour", "Crème nuit"]);
    expect(all.body.meta).toMatchObject({ page: 1, total: 3, totalPages: 1 });
    expect((await api.get("/products?status=active", manager)).body.data).toHaveLength(1);
    expect((await api.get(`/products?categoryId=${corps.id}`, manager)).body.data).toHaveLength(1);
    expect((await api.get("/products?q=CRÈME", manager)).body.meta.total).toBe(2); // capitals do not matter
    expect((await api.get("/products?q=creme", manager)).body.meta.total).toBe(0); // accents do: write them
    expect((await api.get("/products?q=crème", manager)).body.meta.total).toBe(2);
    expect((await api.get("/products?q=sèche", manager)).body.meta.total).toBe(1);
    const page = await api.get("/products?limit=2&page=2&sort=-price", manager);
    expect(page.body.data.map((p: { name: string }) => p.name)).toEqual(["Huile corps"]);
    expect(page.body.meta).toMatchObject({ page: 2, limit: 2, total: 3, totalPages: 2 });
    expect((await api.get("/products?sort=cost", manager)).status).toBe(400);
    expect((await api.get("/products?limit=500", manager)).status).toBe(400);
  });
});

describe("storefront", () => {
  it("shows only products on sale in an active category, without anything private", async () => {
    const visage = await makeCategory("Visage");
    const hidden = await makeCategory("Cachée");
    const onSale = await makeOnSale(visage.id, { name: "Crème jour", variants: [{ sku: "PUB-1" }, { sku: "PUB-2", label: "Grand", price: 15_000 }], badges: ["bestseller"], compareAtPrice: 14_000 });
    await makeProduct(visage.id, { name: "Brouillon", variants: [{ sku: "PUB-3" }] });
    const archived = await makeOnSale(visage.id, { name: "Archivé", variants: [{ sku: "PUB-4" }] });
    await api.post(`/products/${archived.id}/status`, { status: "archived" });
    const inHidden = await makeOnSale(hidden.id, { name: "Dans catégorie cachée", variants: [{ sku: "PUB-5" }] });
    await db.category.update({ where: { id: hidden.id }, data: { active: false } }); // as if switched off after the fact

    const list = await api.get("/catalog/products");
    expect(list.status).toBe(200);
    expect(list.headers["cache-control"]).toBe("public, max-age=60");
    expect(list.body.data.map((p: { name: string }) => p.name)).toEqual(["Crème jour"]);
    const view = publicProductSchema.strict().parse(list.body.data[0]);
    expect(view.variants.map((v) => v.price)).toEqual([12_000, 15_000]);
    const text = JSON.stringify(list.body);
    for (const secret of ["PUB-1", "6000", "\"cost\"", "\"status\"", "\"sku\""]) expect(text).not.toContain(secret);

    expect((await api.get(`/catalog/products/${onSale.slug}`)).status).toBe(200);
    for (const slug of ["brouillon", "archive", inHidden.slug, "inconnu"]) expect((await api.get(`/catalog/products/${slug}`)).status).toBe(404);
    expect((await api.get("/catalog/products/Pas Un Slug")).status).toBe(400);
  });

  it("lists active categories, filters by category and search, sorts and paginates", async () => {
    const visage = await makeCategory("Visage");
    const corps = await makeCategory("Corps", { position: 2 });
    const off = await makeCategory("Éteinte");
    await api.patch(`/categories/${off.id}`, { active: false });
    await makeOnSale(visage.id, { name: "Sérum A", price: 9_000, variants: [{ sku: "L-1" }] });
    await makeOnSale(corps.id, { name: "Huile B", price: 7_000, variants: [{ sku: "L-2" }] });
    await makeOnSale(corps.id, { name: "Gel C", price: 8_000, variants: [{ sku: "L-3" }] });

    const categories = await api.get("/catalog/categories");
    expect(categories.body.data.map((c: unknown) => publicCategorySchema.strict().parse(c).slug)).toEqual(["visage", "corps"]);
    expect((await api.get("/catalog/products?category=corps")).body.meta.total).toBe(2);
    expect((await api.get("/catalog/products?category=eteinte")).body.meta.total).toBe(0);
    expect((await api.get("/catalog/products?q=huile")).body.data).toHaveLength(1);
    expect((await api.get("/catalog/products?sort=price")).body.data.map((p: { name: string }) => p.name)).toEqual(["Huile B", "Gel C", "Sérum A"]);
    expect((await api.get("/catalog/products?sort=-price&limit=1&page=2")).body.data[0].name).toBe("Gel C");
    expect((await api.get("/catalog/products?sort=cost")).status).toBe(400);
  });
});

describe("database safety net", () => {
  it("refuses amounts the application would never write", async () => {
    const category = await makeCategory();
    const base = { slug: "direct", name: "Direct", categoryId: category.id };
    await expect(db.product.create({ data: { ...base, price: 0 } })).rejects.toThrow();
    await expect(db.product.create({ data: { ...base, price: 1000, cost: -1 } })).rejects.toThrow();
    await expect(db.product.create({ data: { ...base, price: 1000, compareAtPrice: 1000 } })).rejects.toThrow();
  });

  it("does not delete a category that still has products", async () => {
    const category = await makeCategory();
    await makeProduct(category.id);
    await expect(db.category.delete({ where: { id: category.id } })).rejects.toThrow();
  });
});
