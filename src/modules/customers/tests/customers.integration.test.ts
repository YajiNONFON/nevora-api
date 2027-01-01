import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { createIdentityModule } from "@/modules/identity/identity.module";
import { bearerFor, env, inviteMember, logger, ownerBearer } from "@/modules/identity/tests/identity.fixtures";
import { createDb, type Db } from "@/shared/db/prisma";
import { TEST_DATABASE_URL } from "../../../../tests/support/test-db";
import { createTestKeys, uuid, type TestKeys } from "../../../../tests/support/tokens";
import { GuestNotClaimableError, InvalidPhoneError } from "../domain/customer.errors";
import { createCustomersModule } from "../customers.module";
import type { CustomersService } from "../customers.service";
import { addressBody } from "./customers.fixtures";

let db: Db;
let keys: TestKeys;
let app: ReturnType<typeof createApp>;
let customers: CustomersService;

type Who = () => Promise<string>;
const awa: Who = () => bearerFor(keys, 21, "awa@client.test");
const koffi: Who = () => bearerFor(keys, 22, "koffi@client.test");
const MANAGER = "manager@nevora.test";
const PREPARER = "preparer@nevora.test";
const manager: Who = () => bearerFor(keys, 2, MANAGER);
const preparer: Who = () => bearerFor(keys, 3, PREPARER);
const identityOf = (n: number, email: string) => ({ userId: uuid(n), email });

const api = {
  get: async (path: string, who?: Who) => (who ? request(app).get(`/api/v1${path}`).set("Authorization", await who()) : request(app).get(`/api/v1${path}`)),
  post: async (path: string, body: unknown, who: Who) => request(app).post(`/api/v1${path}`).set("Authorization", await who()).send(body as object),
  patch: async (path: string, body: unknown, who: Who) => request(app).patch(`/api/v1${path}`).set("Authorization", await who()).send(body as object),
  del: async (path: string, who: Who) => request(app).delete(`/api/v1${path}`).set("Authorization", await who()),
};

async function clean() {
  await db.customer.deleteMany();
  await db.staffUser.deleteMany();
}

beforeAll(async () => {
  db = createDb(TEST_DATABASE_URL);
  keys = await createTestKeys();
  const identity = createIdentityModule({ db, verify: keys.verify, env, logger });
  const module = createCustomersModule({ db, identity, logger });
  customers = module.service;
  app = createApp({ env, logger, modules: [identity.router, module.router] });
});

beforeEach(async () => {
  await clean();
  await inviteMember(app, keys, MANAGER, "MANAGER", "Gestionnaire");
  await inviteMember(app, keys, PREPARER, "PREPARER", "Préparateur");
});

afterAll(async () => {
  await clean();
  await db.$disconnect();
});

describe("account", () => {
  it("needs a sign-in", async () => {
    for (const path of ["/account"]) expect((await api.get(path)).status).toBe(401);
    expect((await request(app).delete("/api/v1/account")).status).toBe(401);
  });

  it("creates the customer on first use from the verified sign-in, and never twice", async () => {
    const first = await api.get("/account", awa);
    expect(first.status).toBe(200);
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(first.body.data).toMatchObject({ fullName: "awa", email: "awa@client.test", phone: null, addresses: [] });
    const second = await api.get("/account", awa);
    expect(second.body.data.id).toBe(first.body.data.id);
    expect(await db.customer.count()).toBe(1);
  });

  it("makes one customer when the first requests arrive together", async () => {
    const token = await awa();
    const results = await Promise.all(Array.from({ length: 6 }, () => request(app).get("/api/v1/account").set("Authorization", token)));
    expect(results.map((r) => r.status)).toEqual([200, 200, 200, 200, 200, 200]);
    expect(new Set(results.map((r) => r.body.data.id)).size).toBe(1);
    expect(await db.customer.count()).toBe(1);
  });

  it("updates the name and the phone, stores one canonical phone, and lets the phone be removed", async () => {
    await api.get("/account", awa);
    const res = await api.patch("/account", { fullName: "Awa Koffi", phone: "97 00 00 00" }, awa);
    expect(res.body.data).toMatchObject({ fullName: "Awa Koffi", phone: "+22997000000" });
    expect((await api.patch("/account", { phone: null }, awa)).body.data.phone).toBeNull();
  });

  it("refuses bad profile changes", async () => {
    expect((await api.patch("/account", {}, awa)).status).toBe(400);
    expect((await api.patch("/account", { phone: "abc" }, awa)).status).toBe(400);
    expect((await api.patch("/account", { fullName: "A" }, awa)).status).toBe(400);
    expect((await api.patch("/account", { email: "x@y.test" }, awa)).status).toBe(400);
  });

  it("keeps every customer's data to themselves", async () => {
    const mine = await api.post("/account/addresses", addressBody(), awa);
    expect((await api.get("/account", koffi)).body.data.addresses).toEqual([]);
    expect((await api.patch(`/account/addresses/${mine.body.data.id}`, { city: "Porto-Novo" }, koffi)).status).toBe(404);
    expect((await api.del(`/account/addresses/${mine.body.data.id}`, koffi)).status).toBe(404);
    expect((await api.get("/account", awa)).body.data.addresses[0].city).toBe("Cotonou");
  });
});

describe("addresses", () => {
  it("saves an address, normalises the phone, and makes the first one the default", async () => {
    const res = await api.post("/account/addresses", addressBody(), awa);
    expect(res.status).toBe(201);
    expect(res.body.data).toMatchObject({ phone: "+2290102030405", isDefault: true, city: "Cotonou", landmark: "Face à la pharmacie" });
  });

  it("keeps exactly one default whatever is added, changed or deleted", async () => {
    const a = (await api.post("/account/addresses", addressBody({ label: "A" }), awa)).body.data;
    const b = (await api.post("/account/addresses", addressBody({ label: "B" }), awa)).body.data;
    const c = (await api.post("/account/addresses", addressBody({ label: "C", isDefault: true }), awa)).body.data;
    const defaults = async () => (await api.get("/account", awa)).body.data.addresses.filter((x: { isDefault: boolean }) => x.isDefault).map((x: { label: string }) => x.label);
    expect(await defaults()).toEqual(["C"]);
    await api.patch(`/account/addresses/${b.id}`, { isDefault: true }, awa);
    expect(await defaults()).toEqual(["B"]);
    // The default cannot just be switched off.
    await api.patch(`/account/addresses/${b.id}`, { isDefault: false }, awa);
    expect(await defaults()).toEqual(["B"]);
    // Deleting the default hands it to the oldest address left.
    expect((await api.del(`/account/addresses/${b.id}`, awa)).status).toBe(204);
    expect(await defaults()).toEqual(["A"]);
    await api.del(`/account/addresses/${c.id}`, awa);
    await api.del(`/account/addresses/${a.id}`, awa);
    expect((await api.get("/account", awa)).body.data.addresses).toEqual([]);
  });

  it("lists the default address first", async () => {
    await api.post("/account/addresses", addressBody({ label: "A" }), awa);
    await api.post("/account/addresses", addressBody({ label: "B", isDefault: true }), awa);
    expect((await api.get("/account", awa)).body.data.addresses.map((x: { label: string }) => x.label)).toEqual(["B", "A"]);
  });

  it("stops at ten addresses, even when they are added together", async () => {
    await api.get("/account", awa);
    const results = await Promise.all(Array.from({ length: 13 }, (_, i) => api.post("/account/addresses", addressBody({ label: `N${i}` }), awa)));
    expect(results.filter((r) => r.status === 201)).toHaveLength(10);
    expect(results.filter((r) => r.status === 422)).toHaveLength(3);
    const account = (await api.get("/account", awa)).body.data;
    expect(account.addresses).toHaveLength(10);
    expect(account.addresses.filter((x: { isDefault: boolean }) => x.isDefault)).toHaveLength(1);
  });

  it("refuses invalid addresses and unknown fields", async () => {
    expect((await api.post("/account/addresses", addressBody({ phone: "xx" }), awa)).status).toBe(400);
    expect((await api.post("/account/addresses", addressBody({ city: "" }), awa)).status).toBe(400);
    expect((await api.post("/account/addresses", addressBody({ details: "ab" }), awa)).status).toBe(400);
    expect((await api.post("/account/addresses", addressBody({ customerId: uuid(1) }), awa)).status).toBe(400);
    expect((await api.patch(`/account/addresses/${uuid(5)}`, {}, awa)).status).toBe(400);
    expect((await api.patch(`/account/addresses/${uuid(5)}`, { city: "Parakou" }, awa)).status).toBe(404);
    expect((await api.del("/account/addresses/not-a-uuid", awa)).status).toBe(400);
  });
});

describe("erasing an account", () => {
  it("removes the personal data, keeps an empty row, and starts fresh on the next sign-in", async () => {
    await api.patch("/account", { fullName: "Awa Koffi", phone: "97000000" }, awa);
    await api.post("/account/addresses", addressBody(), awa);
    const before = (await api.get("/account", awa)).body.data.id;
    expect((await api.del("/account", awa)).status).toBe(204);
    const row = await db.customer.findUniqueOrThrow({ where: { id: before } });
    expect(row).toMatchObject({ fullName: "Client supprimé", email: null, phone: null, authUserId: null });
    expect(row.anonymizedAt).not.toBeNull();
    expect(await db.customerAddress.count()).toBe(0);
    const again = (await api.get("/account", awa)).body.data;
    expect(again.id).not.toBe(before);
    expect(again.addresses).toEqual([]);
  });
});

describe("team access", () => {
  it("needs the customers permission", async () => {
    await api.get("/account", awa);
    expect((await api.get("/customers")).status).toBe(401);
    expect((await api.get("/customers", preparer)).status).toBe(403);
    expect((await api.get("/customers", manager)).status).toBe(200);
    expect((await api.get("/customers", () => ownerBearer(keys))).status).toBe(200);
    expect((await api.get("/customers", awa)).status).toBe(403);
  });

  it("lists, searches and shows customers without any sign-in identifier", async () => {
    await api.patch("/account", { fullName: "Awa Koffi", phone: "97 00 00 00" }, awa);
    await api.patch("/account", { fullName: "Koffi Mensah" }, koffi);
    await customers.findOrCreateGuest({ fullName: "Invité Sans Compte", phone: "96 11 11 11" });
    const all = await api.get("/customers", manager);
    expect(all.body.meta.total).toBe(3);
    expect(JSON.stringify(all.body)).not.toContain("authUserId");
    expect(all.body.data.filter((c: { hasAccount: boolean }) => c.hasAccount)).toHaveLength(2);
    expect((await api.get("/customers?q=mensah", manager)).body.data.map((c: { fullName: string }) => c.fullName)).toEqual(["Koffi Mensah"]);
    expect((await api.get("/customers?q=97%2000%2000", manager)).body.data.map((c: { fullName: string }) => c.fullName)).toEqual(["Awa Koffi"]);
    expect((await api.get("/customers?q=awa@client", manager)).body.meta.total).toBe(1);
    expect((await api.get("/customers?sort=fullName", manager)).body.data[0].fullName).toBe("Awa Koffi");
    expect((await api.get("/customers?limit=2&page=2", manager)).body.data).toHaveLength(1);
    const id = all.body.data[0].id;
    await api.post("/account/addresses", addressBody(), awa);
    const awaId = (await api.get("/account", awa)).body.data.id;
    const detail = await api.get(`/customers/${awaId}`, manager);
    expect(detail.body.data).toMatchObject({ fullName: "Awa Koffi", hasAccount: true, addresses: [{ city: "Cotonou" }] });
    expect((await api.get(`/customers/${uuid(9)}`, manager)).status).toBe(404);
    expect((await api.get("/customers/nope", manager)).status).toBe(400);
    expect(id).toBeTruthy();
  });

  it("does not list erased customers", async () => {
    await api.get("/account", awa);
    await api.del("/account", awa);
    expect((await api.get("/customers", manager)).body.meta.total).toBe(0);
  });
});

describe("guests (used by orders)", () => {
  it("makes one profile per phone number, however it is typed, even when orders arrive together", async () => {
    const results = await Promise.all(
      ["97 00 00 00", "+229 97000000", "0022997000000", "97000000", "97.00.00.00", "+229-97-00-00-00"].map((phone) => customers.findOrCreateGuest({ fullName: "Awa", phone })),
    );
    expect(new Set(results.map((c) => c.id)).size).toBe(1);
    expect(await db.customer.count()).toBe(1);
    expect(results[0]).toMatchObject({ phone: "+22997000000", authUserId: null });
  });

  it("keeps the first name, and learns an e-mail it did not have", async () => {
    const first = await customers.findOrCreateGuest({ fullName: "Awa Koffi", phone: "97000000" });
    const again = await customers.findOrCreateGuest({ fullName: "Autre Nom", phone: "97000000", email: " Awa@Mail.TEST " });
    expect(again.id).toBe(first.id);
    expect(again).toMatchObject({ fullName: "Awa Koffi", email: "awa@mail.test" });
    const third = await customers.findOrCreateGuest({ fullName: "X", phone: "97000000", email: "autre@mail.test" });
    expect(third.email).toBe("awa@mail.test");
  });

  it("never attaches a guest order to someone's account because the phone matches", async () => {
    await api.patch("/account", { phone: "97 00 00 00" }, awa);
    const guest = await customers.findOrCreateGuest({ fullName: "Quelqu’un d’autre", phone: "97000000" });
    const account = (await api.get("/account", awa)).body.data;
    expect(guest.id).not.toBe(account.id);
    expect(guest.authUserId).toBeNull();
    expect(await db.customer.count()).toBe(2);
  });

  it("refuses a phone number that is not one", async () => {
    await expect(customers.findOrCreateGuest({ fullName: "Awa", phone: "abc" })).rejects.toBeInstanceOf(InvalidPhoneError);
  });
});

describe("claiming a guest profile", () => {
  it("attaches the guest to the account: history follows, the guest disappears from the list, the phone is kept", async () => {
    const guest = await customers.findOrCreateGuest({ fullName: "Awa Invitée", phone: "97000000" });
    const claimed = await customers.claimGuest(identityOf(21, "awa@client.test"), guest.id);
    expect(claimed.phone).toBe("+22997000000");
    expect(await customers.canonicalId(guest.id)).toBe(claimed.id);
    expect(await customers.canonicalId(claimed.id)).toBe(claimed.id);
    expect((await api.get(`/customers/${guest.id}`, manager)).body.data.id).toBe(claimed.id);
    expect((await api.get("/customers", manager)).body.meta.total).toBe(1);
  });

  it("does not replace a phone the account already has", async () => {
    await api.patch("/account", { phone: "96111111" }, awa);
    const guest = await customers.findOrCreateGuest({ fullName: "Awa", phone: "97000000" });
    expect((await customers.claimGuest(identityOf(21, "awa@client.test"), guest.id)).phone).toBe("+22996111111");
  });

  it("refuses anything that is not an open guest: an account, an erased profile, an already claimed guest, itself, or nothing", async () => {
    const guest = await customers.findOrCreateGuest({ fullName: "Awa", phone: "97000000" });
    const other = (await api.get("/account", koffi)).body.data.id;
    const me = identityOf(21, "awa@client.test");
    await expect(customers.claimGuest(me, other)).rejects.toBeInstanceOf(GuestNotClaimableError);
    const mine = (await api.get("/account", awa)).body.data.id;
    await expect(customers.claimGuest(me, mine)).rejects.toBeInstanceOf(GuestNotClaimableError);
    await expect(customers.claimGuest(me, uuid(99))).rejects.toBeInstanceOf(GuestNotClaimableError);
    await customers.claimGuest(me, guest.id);
    await expect(customers.claimGuest(identityOf(22, "koffi@client.test"), guest.id)).rejects.toBeInstanceOf(GuestNotClaimableError);
    const erased = await customers.findOrCreateGuest({ fullName: "Effacé", phone: "96222222" });
    await db.customer.update({ where: { id: erased.id }, data: { anonymizedAt: new Date() } });
    await expect(customers.claimGuest(me, erased.id)).rejects.toBeInstanceOf(GuestNotClaimableError);
  });

  it("lets only one of two simultaneous claims win", async () => {
    const guest = await customers.findOrCreateGuest({ fullName: "Awa", phone: "97000000" });
    const outcomes = await Promise.allSettled([customers.claimGuest(identityOf(21, "awa@client.test"), guest.id), customers.claimGuest(identityOf(22, "koffi@client.test"), guest.id)]);
    expect(outcomes.filter((o) => o.status === "fulfilled")).toHaveLength(1);
    expect(outcomes.filter((o) => o.status === "rejected")).toHaveLength(1);
    const row = await db.customer.findUniqueOrThrow({ where: { id: guest.id } });
    expect(row.mergedIntoId).not.toBeNull();
  });
});
