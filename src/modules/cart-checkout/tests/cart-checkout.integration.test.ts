import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { loadEnv } from "@/config/env";
import { createCatalogModule } from "@/modules/catalog/catalog.module";
import { createInventoryModule } from "@/modules/inventory/inventory.module";
import type { InventoryService } from "@/modules/inventory/inventory.service";
import { createIdentityModule } from "@/modules/identity/identity.module";
import { env as identityEnv, logger } from "@/modules/identity/tests/identity.fixtures";
import { createDb, type Db } from "@/shared/db/prisma";
import { TEST_DATABASE_URL } from "../../../../tests/support/test-db";
import { createTestKeys } from "../../../../tests/support/tokens";
import { CartNotOrderableError } from "../domain/cart.errors";
import { createCartCheckoutModule, type CartCheckoutModule } from "../cart-checkout.module";

let db: Db;
let app: ReturnType<typeof createApp>;
let stock: InventoryService;
let checkout: CartCheckoutModule;
let counter = 0;

const quote = (body: unknown) => request(app).post("/api/v1/checkout/quote").send(body as object);

async function makeVariant(options: { status?: "draft" | "active" | "archived"; categoryActive?: boolean; variantActive?: boolean; price?: number; variantPrice?: number | null; onHand?: number } = {}) {
  counter += 1;
  const category = await db.category.create({ data: { slug: `cat-${counter}`, name: `Catégorie ${counter}`, active: options.categoryActive ?? true } });
  const product = await db.product.create({
    data: {
      slug: `produit-${counter}`,
      name: `Produit ${counter}`,
      categoryId: category.id,
      price: options.price ?? 5_000,
      status: options.status ?? "active",
      images: { create: [{ url: `https://res.cloudinary.com/demo/${counter}.jpg`, position: 0 }] },
      variants: { create: [{ sku: `CK-${counter}`, active: options.variantActive ?? true, price: options.variantPrice ?? null }] },
    },
    include: { variants: true },
  });
  const variantId = product.variants[0]!.id;
  if (options.onHand !== undefined) await db.inventoryItem.create({ data: { variantId, onHand: options.onHand } });
  return variantId;
}

async function clean() {
  await db.stockMovement.deleteMany();
  await db.stockReservation.deleteMany();
  await db.inventoryItem.deleteMany();
  await db.product.deleteMany();
  await db.category.deleteMany();
}

beforeAll(async () => {
  db = createDb(TEST_DATABASE_URL);
  const keys = await createTestKeys();
  const identity = createIdentityModule({ db, verify: keys.verify, env: identityEnv, logger });
  const env = loadEnv({ NODE_ENV: "test" });
  const catalog = createCatalogModule({ db, identity, env, logger });
  const inventory = createInventoryModule({ db, identity, env, logger });
  stock = inventory.service;
  checkout = createCartCheckoutModule({ catalog: catalog.service, inventory: inventory.service, logger });
  app = createApp({ env: identityEnv, logger, modules: [checkout.router] });
});

beforeEach(clean);
afterAll(async () => {
  await clean();
  await db.$disconnect();
});

describe("POST /checkout/quote", () => {
  it("prices a guest cart from the server data, without any sign-in", async () => {
    const a = await makeVariant({ price: 5_000, onHand: 10 });
    const b = await makeVariant({ price: 9_000, variantPrice: 7_500, onHand: 4 });
    const res = await quote({ lines: [{ variantId: a, quantity: 2 }, { variantId: b, quantity: 1 }] });
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("no-store");
    expect(res.body.data.orderable).toBe(true);
    expect(res.body.data.totals).toEqual({ itemCount: 3, subtotal: 17_500, total: 17_500 });
    expect(res.body.data.lines[1]).toMatchObject({ unitPrice: 7_500, lineTotal: 7_500, imageUrl: expect.stringContaining("cloudinary") });
    expect(JSON.stringify(res.body)).not.toContain("cost");
  });

  it("reports stock problems per line and stays answerable", async () => {
    const out = await makeVariant({ onHand: 0 });
    const noRow = await makeVariant();
    const few = await makeVariant({ onHand: 2 });
    const res = await quote({ lines: [{ variantId: out, quantity: 1 }, { variantId: noRow, quantity: 1 }, { variantId: few, quantity: 3 }] });
    expect(res.status).toBe(200);
    expect(res.body.data.orderable).toBe(false);
    expect(res.body.data.lines.map((line: { issues: { code: string }[] }) => line.issues[0]!.code)).toEqual(["out_of_stock", "out_of_stock", "not_enough_stock"]);
    expect(res.body.data.lines[2].issues[0].available).toBe(2);
  });

  it("does not count held units as available, and counts expired holds as free", async () => {
    const id = await makeVariant({ onHand: 5 });
    await stock.reserve({ reference: "HOLD-1", lines: [{ variantId: id, quantity: 4 }], expiresAt: new Date(Date.now() + 3_600_000) });
    const held = await quote({ lines: [{ variantId: id, quantity: 2 }] });
    expect(held.body.data.lines[0].issues[0]).toMatchObject({ code: "not_enough_stock", available: 1 });
    await db.stockReservation.updateMany({ data: { expiresAt: new Date(Date.now() - 1_000) } });
    const freed = await quote({ lines: [{ variantId: id, quantity: 2 }] });
    expect(freed.body.data.orderable).toBe(true);
  });

  it("treats draft, archived, inactive-category and inactive-variant items as unavailable and hides them", async () => {
    const ids = [await makeVariant({ status: "draft", onHand: 5 }), await makeVariant({ status: "archived", onHand: 5 }), await makeVariant({ categoryActive: false, onHand: 5 }), await makeVariant({ variantActive: false, onHand: 5 })];
    const res = await quote({ lines: ids.map((variantId) => ({ variantId, quantity: 1 })) });
    expect(res.status).toBe(200);
    for (const line of res.body.data.lines) {
      expect(line).toMatchObject({ name: null, unitPrice: null, lineTotal: 0 });
      expect(line.issues[0].code).toBe("unavailable");
    }
    expect(res.body.data.totals.subtotal).toBe(0);
  });

  it("reports an unknown variant as unavailable", async () => {
    const res = await quote({ lines: [{ variantId: "00000000-0000-4000-8000-00000000dead", quantity: 1 }] });
    expect(res.body.data.lines[0].issues[0].code).toBe("unavailable");
  });

  it("tells the customer when the price changed since they added the item", async () => {
    const id = await makeVariant({ price: 6_000, onHand: 3 });
    const res = await quote({ lines: [{ variantId: id, quantity: 1, expectedUnitPrice: 5_000 }] });
    expect(res.body.data.lines[0]).toMatchObject({ unitPrice: 6_000, issues: [{ code: "price_changed", unitPrice: 6_000 }] });
  });

  it("rejects malformed carts", async () => {
    const id = await makeVariant({ onHand: 3 });
    expect((await quote({ lines: [] })).status).toBe(400);
    expect((await quote({})).status).toBe(400);
    expect((await quote({ lines: [{ variantId: "nope", quantity: 1 }] })).status).toBe(400);
    expect((await quote({ lines: [{ variantId: id, quantity: 0 }] })).status).toBe(400);
    expect((await quote({ lines: [{ variantId: id, quantity: 1.5 }] })).status).toBe(400);
    expect((await quote({ lines: [{ variantId: id, quantity: 1, unitPrice: 1 }] })).status).toBe(400);
    expect((await quote({ lines: Array.from({ length: 51 }, () => ({ variantId: id, quantity: 1 })) })).status).toBe(400);
  });

  it("refuses a filled honeypot before doing any work, and accepts an empty one", async () => {
    const id = await makeVariant({ onHand: 3 });
    const bot = await quote({ lines: [{ variantId: id, quantity: 1 }], company: "ACME" });
    expect(bot.status).toBe(400);
    expect(bot.body.error.message).toBe("Requête invalide.");
    expect((await quote({ lines: [{ variantId: id, quantity: 1 }], company: "" })).status).toBe(200);
  });
});

describe("service.prepare", () => {
  it("returns the priced cart when it can be ordered and refuses otherwise, naming the lines", async () => {
    const good = await makeVariant({ onHand: 3 });
    const short = await makeVariant({ onHand: 1 });
    expect((await checkout.service.prepare([{ variantId: good, quantity: 3 }])).totals.subtotal).toBe(15_000);
    const failure = await checkout.service.prepare([{ variantId: good, quantity: 1 }, { variantId: short, quantity: 2 }]).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(CartNotOrderableError);
    expect((failure as CartNotOrderableError).details).toEqual({ lines: [{ variantId: short, issues: [expect.objectContaining({ code: "not_enough_stock", available: 1 })] }] });
  });
});
