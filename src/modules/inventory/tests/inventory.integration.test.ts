import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { loadEnv } from "@/config/env";
import { createIdentityModule } from "@/modules/identity/identity.module";
import { bearerFor, env as identityEnv, inviteMember, logger, ownerBearer } from "@/modules/identity/tests/identity.fixtures";
import { createDb, type Db } from "@/shared/db/prisma";
import { TEST_DATABASE_URL } from "../../../../tests/support/test-db";
import { createTestKeys, type TestKeys } from "../../../../tests/support/tokens";
import { InsufficientStockError, ReferenceAlreadyReservedError, ReservationDeadlineError, ReservationNotActiveError, ReservationNotFoundError } from "../domain/inventory.errors";
import { availabilitySchema, movementSchema, stockItemSchema } from "../inventory.dto";
import { createInventoryModule } from "../inventory.module";
import type { InventoryService } from "../inventory.service";

const CRON_SECRET = "test-cron-secret-with-24-chars!";
const MANAGER_EMAIL = "manager@nevora.test";
const PREPARER_EMAIL = "preparer@nevora.test";

let db: Db;
let keys: TestKeys;
let app: ReturnType<typeof createApp>;
let appWithoutJobs: ReturnType<typeof createApp>;
let stock: InventoryService;
let nowMs = Date.parse("2026-12-29T10:00:00Z");
const clock = () => new Date(nowMs);
const minutes = (n: number) => new Date(nowMs + n * 60_000);
const advance = (n: number) => {
  nowMs += n * 60_000;
};

type Who = () => Promise<string>;
const owner: Who = () => ownerBearer(keys);
const manager: Who = () => bearerFor(keys, 2, MANAGER_EMAIL);
const preparer: Who = () => bearerFor(keys, 3, PREPARER_EMAIL);

const api = {
  get: async (path: string, who?: Who) => (who ? request(app).get(`/api/v1${path}`).set("Authorization", await who()) : request(app).get(`/api/v1${path}`)),
  post: async (path: string, body: unknown, who: Who = manager) => request(app).post(`/api/v1${path}`).set("Authorization", await who()).send(body as object),
  patch: async (path: string, body: unknown, who: Who = manager) => request(app).patch(`/api/v1${path}`).set("Authorization", await who()).send(body as object),
};

let counter = 0;

/** A product with one variant, straight in the database (the catalogue module has its own tests). */
async function makeVariant(options: { status?: "draft" | "active" | "archived"; name?: string; stockOnHand?: number; categoryActive?: boolean; variantActive?: boolean } = {}) {
  counter += 1;
  const category = await db.category.create({ data: { slug: `cat-${counter}`, name: `Catégorie ${counter}`, active: options.categoryActive ?? true } });
  const product = await db.product.create({
    data: {
      slug: `produit-${counter}`,
      name: options.name ?? `Produit ${counter}`,
      categoryId: category.id,
      price: 5_000,
      status: options.status ?? "active",
      variants: { create: [{ sku: `SKU-${counter}`, active: options.variantActive ?? true }] },
    },
    include: { variants: true },
  });
  const variantId = product.variants[0]!.id;
  if (options.stockOnHand) await api.post(`/stock/${variantId}/movements`, { type: "entry", quantity: options.stockOnHand });
  return { variantId, productId: product.id };
}

const stockOf = async (variantId: string) => stockItemSchema.parse((await api.get(`/stock/${variantId}`, manager)).body.data);

async function clean() {
  await db.stockMovement.deleteMany();
  await db.stockReservation.deleteMany();
  await db.inventoryItem.deleteMany();
  await db.product.deleteMany();
  await db.category.deleteMany();
  await db.storeSettings.deleteMany();
  await db.staffUser.deleteMany();
}

beforeAll(async () => {
  db = createDb(TEST_DATABASE_URL);
  keys = await createTestKeys();
  const identity = createIdentityModule({ db, verify: keys.verify, env: identityEnv, logger });
  const inventory = createInventoryModule({ db, identity, env: loadEnv({ NODE_ENV: "test", CRON_SECRET }), logger, now: clock });
  stock = inventory.service;
  app = createApp({ env: identityEnv, logger, modules: [identity.router, inventory.router] });
  const noJobs = createInventoryModule({ db, identity, env: loadEnv({ NODE_ENV: "test" }), logger, now: clock });
  appWithoutJobs = createApp({ env: identityEnv, logger, modules: [identity.router, noJobs.router] });
});

beforeEach(async () => {
  await clean();
  await inviteMember(app, keys, MANAGER_EMAIL, "MANAGER", "Gestionnaire");
  await inviteMember(app, keys, PREPARER_EMAIL, "PREPARER", "Préparateur");
});

afterAll(async () => {
  await clean();
  await db.$disconnect();
});

describe("access", () => {
  it("keeps stock management for people with the stock permission", async () => {
    const { variantId } = await makeVariant();
    for (const path of ["/stock", `/stock/${variantId}`, `/stock/${variantId}/movements`]) {
      expect((await api.get(path)).status).toBe(401);
      expect((await api.get(path, preparer)).status).toBe(403);
      expect((await api.get(path, manager)).status).toBe(200);
    }
    expect((await api.post(`/stock/${variantId}/movements`, { type: "entry", quantity: 1 }, preparer)).status).toBe(403);
    expect((await api.patch(`/stock/${variantId}`, { threshold: 1 }, preparer)).status).toBe(403);
  });
});

describe("manual movements", () => {
  it("starts at zero, adds stock on entry and keeps a history with who did it", async () => {
    const { variantId } = await makeVariant();
    expect(await stockOf(variantId)).toMatchObject({ onHand: 0, reserved: 0, available: 0, level: "out" });
    const res = await api.post(`/stock/${variantId}/movements`, { type: "entry", quantity: 12, reason: "Livraison fournisseur" });
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ movementType: "entry", delta: 12, item: { onHand: 12, available: 12, level: "ok" } });

    await api.post(`/stock/${variantId}/movements`, { type: "loss", quantity: 2, reason: "Flacon cassé" }, owner);
    const history = await api.get(`/stock/${variantId}/movements`, manager);
    const rows = history.body.data.map((row: unknown) => movementSchema.parse(row));
    expect(rows.map((row: { type: string; delta: number; onHandAfter: number }) => [row.type, row.delta, row.onHandAfter])).toEqual([["loss", -2, 10], ["entry", 12, 12]]);
    expect(rows[1].actor.name).toBe("Gestionnaire");
    expect(rows[0].reason).toBe("Flacon cassé");
    expect(history.body.meta.total).toBe(2);
  });

  it("sets the counted quantity on adjustment and records the difference", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 10 });
    const res = await api.post(`/stock/${variantId}/movements`, { type: "adjustment", newQuantity: 7, reason: "Inventaire du samedi" });
    expect(res.body.data).toMatchObject({ delta: -3, item: { onHand: 7 } });
    expect((await api.post(`/stock/${variantId}/movements`, { type: "return", quantity: 1, reason: "Retour client" })).body.data.item.onHand).toBe(8);
  });

  it("never goes below zero and keeps a reason for losses", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 3 });
    const tooMany = await api.post(`/stock/${variantId}/movements`, { type: "loss", quantity: 4, reason: "Perdu" });
    expect(tooMany.status).toBe(422);
    expect((await api.post(`/stock/${variantId}/movements`, { type: "loss", quantity: 1 })).status).toBe(400);
    expect((await api.post(`/stock/${variantId}/movements`, { type: "sale", quantity: 1 })).status).toBe(400);
    expect((await stockOf(variantId)).onHand).toBe(3);
  });

  it("does not remove units that are promised to an order", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 10 });
    await stock.reserve({ reference: "CMD-1", lines: [{ variantId, quantity: 6 }], expiresAt: minutes(30) });
    expect((await api.post(`/stock/${variantId}/movements`, { type: "loss", quantity: 5, reason: "Perdu" })).status).toBe(422);
    expect((await api.post(`/stock/${variantId}/movements`, { type: "adjustment", newQuantity: 5, reason: "Inventaire" })).status).toBe(422);
    expect((await api.post(`/stock/${variantId}/movements`, { type: "loss", quantity: 4, reason: "Perdu" })).status).toBe(201);
    expect(await stockOf(variantId)).toMatchObject({ onHand: 6, reserved: 6, available: 0, level: "out" });
  });

  it("answers 404 for an unknown variant", async () => {
    const unknown = "00000000-0000-4000-8000-000000000999";
    expect((await api.post(`/stock/${unknown}/movements`, { type: "entry", quantity: 1 })).status).toBe(404);
    expect((await api.get(`/stock/${unknown}`, manager)).status).toBe(404);
    expect((await api.get(`/stock/${unknown}/movements`, manager)).status).toBe(404);
    expect((await api.patch(`/stock/${unknown}`, { threshold: 1 })).status).toBe(404);
  });

  it("records one movement at a time even when several arrive together, and the history adds up", async () => {
    const { variantId } = await makeVariant();
    const results = await Promise.all(Array.from({ length: 10 }, () => api.post(`/stock/${variantId}/movements`, { type: "entry", quantity: 3 })));
    expect(results.every((res) => res.status === 201)).toBe(true);
    expect((await stockOf(variantId)).onHand).toBe(30);
    const sum = await db.stockMovement.aggregate({ where: { variantId }, _sum: { delta: true } });
    expect(sum._sum.delta).toBe(30);
  });
});

describe("listing and alerts", () => {
  it("lists variants with their stock, filters, paginates and hides archived products", async () => {
    const a = await makeVariant({ name: "Sérum A", stockOnHand: 10 });
    const b = await makeVariant({ name: "Huile B", stockOnHand: 2 });
    await makeVariant({ name: "Gel C" });
    await makeVariant({ name: "Vieux D", status: "archived" });
    await api.patch(`/stock/${b.variantId}`, { threshold: 5 });

    const all = await api.get("/stock", manager);
    expect(all.body.data.map((row: { productName: string }) => row.productName)).toEqual(["Gel C", "Huile B", "Sérum A"]);
    expect(all.body.meta).toMatchObject({ total: 3, totalPages: 1 });
    expect(all.body.data.map((row: unknown) => stockItemSchema.parse(row).level)).toEqual(["out", "low", "ok"]);

    const alerts = await api.get("/stock?alert=true", manager);
    expect(alerts.body.data.map((row: { productName: string }) => row.productName)).toEqual(["Gel C", "Huile B"]);
    expect((await api.get("/stock?q=sérum", manager)).body.data).toHaveLength(1);
    expect((await api.get(`/stock?productId=${a.productId}`, manager)).body.data).toHaveLength(1);
    expect((await api.get("/stock?limit=2&page=2", manager)).body.data).toHaveLength(1);
    expect((await api.get("/stock?alert=maybe", manager)).status).toBe(400);
    expect((await api.patch(`/stock/${b.variantId}`, { threshold: -1 })).status).toBe(400);
  });
});

describe("reserving stock", () => {
  it("holds the units, lowers what is available and writes a movement", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 10 });
    const [reservation] = await stock.reserve({ reference: "CMD-1", lines: [{ variantId, quantity: 4 }], expiresAt: minutes(30) });
    expect(reservation).toMatchObject({ reference: "CMD-1", variantId, quantity: 4, status: "active" });
    expect(await stockOf(variantId)).toMatchObject({ onHand: 10, reserved: 4, available: 6 });
    const last = (await api.get(`/stock/${variantId}/movements`, manager)).body.data[0];
    expect(last).toMatchObject({ type: "reservation", delta: 0, reservedDelta: 4, reference: "CMD-1", reservedAfter: 4 });
  });

  it("is all or nothing: one short variant reserves nothing and every shortage is reported", async () => {
    const a = await makeVariant({ stockOnHand: 5 });
    const b = await makeVariant({ stockOnHand: 1 });
    const failure = await stock
      .reserve({ reference: "CMD-2", lines: [{ variantId: a.variantId, quantity: 2 }, { variantId: b.variantId, quantity: 3 }], expiresAt: minutes(30) })
      .catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(InsufficientStockError);
    expect((failure as InsufficientStockError).shortages).toEqual([{ variantId: b.variantId, requested: 3, available: 1 }]);
    expect((await stockOf(a.variantId)).reserved).toBe(0);
    expect(await db.stockReservation.count()).toBe(0);
  });

  it("adds up a variant listed twice, and refuses bad lines, a reused reference, a past deadline and an unknown variant", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 10 });
    await stock.reserve({ reference: "CMD-3", lines: [{ variantId, quantity: 2 }, { variantId, quantity: 3 }], expiresAt: minutes(30) });
    expect((await stockOf(variantId)).reserved).toBe(5);
    await expect(stock.reserve({ reference: "CMD-3", lines: [{ variantId, quantity: 1 }], expiresAt: minutes(30) })).rejects.toBeInstanceOf(ReferenceAlreadyReservedError);
    await expect(stock.reserve({ reference: "CMD-4", lines: [{ variantId, quantity: 1 }], expiresAt: minutes(-1) })).rejects.toBeInstanceOf(ReservationDeadlineError);
    await expect(stock.reserve({ reference: "CMD-5", lines: [], expiresAt: minutes(30) })).rejects.toThrow();
    await expect(stock.reserve({ reference: "CMD-6", lines: [{ variantId, quantity: 0 }], expiresAt: minutes(30) })).rejects.toThrow();
    await expect(stock.reserve({ reference: "CMD-7", lines: [{ variantId, quantity: 1.5 }], expiresAt: minutes(30) })).rejects.toThrow();
    await expect(stock.reserve({ reference: "CMD-8", lines: [{ variantId: "00000000-0000-4000-8000-000000000999", quantity: 1 }], expiresAt: minutes(30) })).rejects.toThrow();
    expect((await stockOf(variantId)).reserved).toBe(5);
  });

  it("never sells the same last unit twice, even when shoppers arrive at the same moment", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 3 });
    const attempts = await Promise.allSettled(Array.from({ length: 12 }, (_, n) => stock.reserve({ reference: `RACE-${n}`, lines: [{ variantId, quantity: 1 }], expiresAt: minutes(30) })));
    expect(attempts.filter((a) => a.status === "fulfilled")).toHaveLength(3);
    const refused = attempts.filter((a): a is PromiseRejectedResult => a.status === "rejected");
    expect(refused).toHaveLength(9);
    expect(refused.every((a) => a.reason instanceof InsufficientStockError)).toBe(true);
    expect(await stockOf(variantId)).toMatchObject({ onHand: 3, reserved: 3, available: 0 });
  });

  it("cannot deadlock when orders list the same variants in opposite order", async () => {
    const a = await makeVariant({ stockOnHand: 50 });
    const b = await makeVariant({ stockOnHand: 50 });
    const runs = Array.from({ length: 20 }, (_, n) =>
      stock.reserve({
        reference: `ORDER-${n}`,
        lines: n % 2 === 0 ? [{ variantId: a.variantId, quantity: 1 }, { variantId: b.variantId, quantity: 1 }] : [{ variantId: b.variantId, quantity: 1 }, { variantId: a.variantId, quantity: 1 }],
        expiresAt: minutes(30),
      }),
    );
    expect((await Promise.allSettled(runs)).every((r) => r.status === "fulfilled")).toBe(true);
    expect((await stockOf(a.variantId)).reserved).toBe(20);
    expect((await stockOf(b.variantId)).reserved).toBe(20);
  });
});

describe("releasing and selling", () => {
  it("gives the units back on release, and a second release changes nothing", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 10 });
    await stock.reserve({ reference: "CMD-1", lines: [{ variantId, quantity: 4 }], expiresAt: minutes(30) });
    expect(await stock.release("CMD-1", "Client a annulé")).toBe(1);
    expect(await stockOf(variantId)).toMatchObject({ onHand: 10, reserved: 0, available: 10 });
    expect(await stock.release("CMD-1")).toBe(0);
    expect((await stockOf(variantId)).reserved).toBe(0);
    await expect(stock.release("UNKNOWN")).rejects.toBeInstanceOf(ReservationNotFoundError);
  });

  it("turns the held units into a sale, once", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 10 });
    await stock.reserve({ reference: "CMD-1", lines: [{ variantId, quantity: 4 }], expiresAt: minutes(30) });
    expect(await stock.convertToSale("CMD-1")).toBe(1);
    expect(await stockOf(variantId)).toMatchObject({ onHand: 6, reserved: 0, available: 6 });
    expect(await stock.convertToSale("CMD-1")).toBe(0);
    expect((await stockOf(variantId)).onHand).toBe(6);
    const last = (await api.get(`/stock/${variantId}/movements`, manager)).body.data[0];
    expect(last).toMatchObject({ type: "sale", delta: -4, reservedDelta: -4, onHandAfter: 6, reference: "CMD-1" });
  });

  it("does not sell what was released or has expired, and does not release a sale", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 10 });
    await stock.reserve({ reference: "A", lines: [{ variantId, quantity: 1 }], expiresAt: minutes(30) });
    await stock.release("A");
    await expect(stock.convertToSale("A")).rejects.toBeInstanceOf(ReservationNotActiveError);

    await stock.reserve({ reference: "B", lines: [{ variantId, quantity: 1 }], expiresAt: minutes(30) });
    advance(31);
    // Past its deadline but not processed yet: still refused, the stock may be re-sold.
    await expect(stock.convertToSale("B")).rejects.toBeInstanceOf(ReservationNotActiveError);
    await stock.expireDue();
    await expect(stock.convertToSale("B")).rejects.toBeInstanceOf(ReservationNotActiveError);

    await stock.reserve({ reference: "C", lines: [{ variantId, quantity: 1 }], expiresAt: minutes(30) });
    await stock.convertToSale("C");
    await expect(stock.release("C")).rejects.toBeInstanceOf(ReservationNotActiveError);
    expect(await stockOf(variantId)).toMatchObject({ onHand: 9, reserved: 0 });
  });
});

describe("expiry", () => {
  it("frees the stock of reservations past their deadline, once", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 10 });
    await stock.reserve({ reference: "OLD", lines: [{ variantId, quantity: 4 }], expiresAt: minutes(30) });
    await stock.reserve({ reference: "NEW", lines: [{ variantId, quantity: 2 }], expiresAt: minutes(90) });
    expect(await stock.expireDue()).toBe(0);
    advance(45);
    expect(await stock.expireDue()).toBe(1);
    expect(await stockOf(variantId)).toMatchObject({ onHand: 10, reserved: 2, available: 8 });
    expect(await stock.expireDue()).toBe(0);
    const statuses = await db.stockReservation.findMany({ orderBy: { reference: "asc" }, select: { reference: true, status: true } });
    expect(statuses).toEqual([{ reference: "NEW", status: "active" }, { reference: "OLD", status: "expired" }]);
    const last = (await api.get(`/stock/${variantId}/movements`, manager)).body.data[0];
    expect(last).toMatchObject({ type: "release", reservedDelta: -4, reason: "Réservation expirée", reference: "OLD" });
  });

  it("frees each reservation exactly once when two runs happen at the same moment", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 50 });
    for (let n = 0; n < 6; n += 1) await stock.reserve({ reference: `R-${n}`, lines: [{ variantId, quantity: 2 }], expiresAt: minutes(30) });
    advance(31);
    const counts = await Promise.all([stock.expireDue(), stock.expireDue(), stock.expireDue()]);
    expect(counts.reduce((a, b) => a + b, 0)).toBe(6);
    expect(await stockOf(variantId)).toMatchObject({ onHand: 50, reserved: 0 });
    expect(await db.stockMovement.count({ where: { variantId, type: "release" } })).toBe(6);
  });

  it("frees expired holds by itself when someone else wants the last unit, without waiting for the scheduler", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 1 });
    await stock.reserve({ reference: "ABANDONED", lines: [{ variantId, quantity: 1 }], expiresAt: minutes(30) });
    await expect(stock.reserve({ reference: "EAGER", lines: [{ variantId, quantity: 1 }], expiresAt: minutes(30) })).rejects.toBeInstanceOf(InsufficientStockError);
    advance(31);
    await expect(stock.reserve({ reference: "EAGER", lines: [{ variantId, quantity: 1 }], expiresAt: minutes(30) })).resolves.toHaveLength(1);
    expect(await stockOf(variantId)).toMatchObject({ onHand: 1, reserved: 1 });
    expect((await db.stockReservation.findFirstOrThrow({ where: { reference: "ABANDONED" } })).status).toBe("expired");
  });
});

describe("scheduler endpoint", () => {
  const call = (secret?: string, target = app) => {
    const req = request(target).post("/api/v1/jobs/expire-reservations");
    return secret === undefined ? req : req.set("X-Cron-Secret", secret);
  };

  it("runs the expiry only for the scheduler that knows the secret", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 10 });
    await stock.reserve({ reference: "OLD", lines: [{ variantId, quantity: 4 }], expiresAt: minutes(30) });
    advance(31);
    expect((await call()).status).toBe(401);
    expect((await call("wrong-secret")).status).toBe(401);
    expect((await stockOf(variantId)).reserved).toBe(4);
    const res = await call(CRON_SECRET);
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ expired: 1 });
    expect((await call(CRON_SECRET)).body.data).toEqual({ expired: 0 });
    expect((await stockOf(variantId)).reserved).toBe(0);
  });

  it("says plainly when no secret is configured, and never accepts an empty one", async () => {
    const res = await call("", appWithoutJobs);
    expect(res.status).toBe(422);
    expect((await call(undefined, appWithoutJobs)).status).toBe(422);
  });
});

describe("storefront availability", () => {
  const availability = (ids: string[]) => api.get(`/catalog/availability?variantIds=${ids.join(",")}`);

  it("answers for variants that can be bought: in stock or not, capped at 10, nothing else", async () => {
    const plenty = await makeVariant({ stockOnHand: 40 });
    const few = await makeVariant({ stockOnHand: 3 });
    const none = await makeVariant();
    const draft = await makeVariant({ status: "draft", stockOnHand: 5 });
    const hiddenCategory = await makeVariant({ categoryActive: false, stockOnHand: 5 });
    const switchedOff = await makeVariant({ variantActive: false, stockOnHand: 5 });
    await stock.reserve({ reference: "CMD-1", lines: [{ variantId: few.variantId, quantity: 1 }], expiresAt: minutes(30) });

    const res = await availability([plenty, few, none, draft, hiddenCategory, switchedOff].map((v) => v.variantId));
    expect(res.status).toBe(200);
    expect(res.headers["cache-control"]).toBe("public, max-age=15");
    const rows = res.body.data.map((row: unknown) => availabilitySchema.strict().parse(row));
    const byId = new Map(rows.map((row: { variantId: string }) => [row.variantId, row]));
    expect(byId.get(plenty.variantId)).toMatchObject({ inStock: true, available: 10 });
    expect(byId.get(few.variantId)).toMatchObject({ inStock: true, available: 2 });
    expect(byId.get(none.variantId)).toMatchObject({ inStock: false, available: 0 });
    for (const hidden of [draft, hiddenCategory, switchedOff]) expect(byId.has(hidden.variantId)).toBe(false);
    expect(JSON.stringify(res.body)).not.toContain("onHand");
  });

  it("refuses a malformed or oversized request", async () => {
    expect((await api.get("/catalog/availability")).status).toBe(400);
    expect((await availability(["nope"])).status).toBe(400);
  });
});

describe("database safety net", () => {
  it("refuses stock the application would never write", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 5 });
    await expect(db.$executeRaw`UPDATE "inventory_items" SET "reserved" = 6 WHERE "variantId" = ${variantId}::uuid`).rejects.toThrow();
    await expect(db.$executeRaw`UPDATE "inventory_items" SET "onHand" = -1 WHERE "variantId" = ${variantId}::uuid`).rejects.toThrow();
    await expect(db.stockReservation.create({ data: { reference: "X", variantId, quantity: 0, expiresAt: minutes(5) } })).rejects.toThrow();
  });

  it("keeps the history when a variant is in use: it cannot be deleted", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 5 });
    await expect(db.productVariant.delete({ where: { id: variantId } })).rejects.toThrow();
  });
});

describe("history adds up", () => {
  it("equals the stock after any mix of operations", async () => {
    const { variantId } = await makeVariant({ stockOnHand: 20 });
    await stock.reserve({ reference: "A", lines: [{ variantId, quantity: 5 }], expiresAt: minutes(30) });
    await stock.reserve({ reference: "B", lines: [{ variantId, quantity: 3 }], expiresAt: minutes(30) });
    await stock.convertToSale("A");
    await stock.release("B");
    await api.post(`/stock/${variantId}/movements`, { type: "loss", quantity: 2, reason: "Cassé" });
    await api.post(`/stock/${variantId}/movements`, { type: "return", quantity: 1, reason: "Retour" });
    const sums = await db.stockMovement.aggregate({ where: { variantId }, _sum: { delta: true, reservedDelta: true } });
    const item = await db.inventoryItem.findUniqueOrThrow({ where: { variantId } });
    expect(sums._sum.delta).toBe(item.onHand);
    expect(sums._sum.reservedDelta).toBe(item.reserved);
    expect(item).toMatchObject({ onHand: 14, reserved: 0 });
  });
});
