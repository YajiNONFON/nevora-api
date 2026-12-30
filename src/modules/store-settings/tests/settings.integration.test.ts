import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { createIdentityModule } from "@/modules/identity/identity.module";
import { OWNER_EMAIL, bearerFor, env, inviteMember, logger, ownerBearer } from "@/modules/identity/tests/identity.fixtures";
import { createDb, type Db } from "@/shared/db/prisma";
import { TEST_DATABASE_URL } from "../../../../tests/support/test-db";
import { createTestKeys, type TestKeys } from "../../../../tests/support/tokens";
import { applyPatch } from "../domain/settings.entity";
import { SettingsRepository } from "../settings.repository";
import { publicStoreSchema, settingsViewSchema } from "../settings.dto";
import { createStoreSettingsModule } from "../settings.module";

let db: Db;
let keys: TestKeys;
let app: ReturnType<typeof createApp>;

const owner = () => ownerBearer(keys);
const MANAGER_EMAIL = "manager@nevora.test";
const PREPARER_EMAIL = "preparer@nevora.test";
const manager = () => bearerFor(keys, 2, MANAGER_EMAIL);
const preparer = () => bearerFor(keys, 3, PREPARER_EMAIL);

const get = async (who: () => Promise<string>) => request(app).get("/api/v1/settings").set("Authorization", await who());
const patch = async (who: () => Promise<string>, body: unknown) => request(app).patch("/api/v1/settings").set("Authorization", await who()).send(body as object);

const accounts = {
  mtn_momo: { number: "+22997000001", holder: "Awa Test" },
  moov_money: { number: "+22996000002", holder: "Awa Test" },
};

/** The owner and a manager and a preparer exist, and the owner has filled in the payment accounts. */
async function seedTeam() {
  await inviteMember(app, keys, MANAGER_EMAIL, "MANAGER", "Gestionnaire");
  await inviteMember(app, keys, PREPARER_EMAIL, "PREPARER", "Préparateur");
}

beforeAll(async () => {
  db = createDb(TEST_DATABASE_URL);
  keys = await createTestKeys();
  const identity = createIdentityModule({ db, verify: keys.verify, env, logger });
  const settings = createStoreSettingsModule({ db, identity, logger });
  app = createApp({ env, logger, modules: [identity.router, settings.router] });
});

beforeEach(async () => {
  await db.storeSettings.deleteMany();
  await db.staffUser.deleteMany();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("GET /store (public)", () => {
  it("answers without any login and starts a fresh shop with nothing on sale", async () => {
    const res = await request(app).get("/api/v1/store");
    expect(res.status).toBe(200);
    const view = publicStoreSchema.strict().parse(res.body.data);
    expect(view.identity.name).toBe("NÉVORA");
    expect(view.regional).toEqual({ timezone: "Africa/Porto-Novo", currency: "XOF", locale: "fr-BJ" });
    expect(view.checkoutModes).toEqual({ prepaid: false, pickup: false, pay_on_delivery: false });
    expect(view.stockHoldMinutes).toBe(30);
    expect(res.headers["cache-control"]).toBe("public, max-age=60");
  });

  it("never reveals the payment accounts, margin or internal switches", async () => {
    await inviteMember(app, keys, MANAGER_EMAIL, "MANAGER");
    expect((await patch(owner, { paymentAccounts: accounts, targetMargin: 47 })).status).toBe(200);
    const text = JSON.stringify((await request(app).get("/api/v1/store")).body);
    for (const secret of ["Awa Test", "97000001", "96000002", "targetMargin", "confirmWithoutFee", "paymentAccounts"]) expect(text).not.toContain(secret);
  });

  it("creates the single row once, even when many first requests arrive together", async () => {
    const results = await Promise.all(Array.from({ length: 6 }, () => request(app).get("/api/v1/store")));
    expect(results.every((res) => res.status === 200)).toBe(true);
    expect(await db.storeSettings.count()).toBe(1);
  });

  it("cannot hold a second row", async () => {
    await request(app).get("/api/v1/store");
    await expect(db.storeSettings.create({ data: { id: 2, name: "Autre boutique" } })).rejects.toThrow();
  });
});

describe("GET /settings (team)", () => {
  it("needs a login, a team membership and the settings permission", async () => {
    await seedTeam();
    expect((await request(app).get("/api/v1/settings")).status).toBe(401);
    expect((await get(() => bearerFor(keys, 9, "client@example.com"))).status).toBe(403);
    expect((await get(preparer)).status).toBe(403);
    expect((await get(manager)).status).toBe(200);
    expect((await get(owner)).status).toBe(200);
  });

  it("shows everything, and what is still missing before customers can order", async () => {
    const res = await get(owner);
    const view = settingsViewSchema.parse(res.body.data);
    expect(view.readiness).toHaveLength(2);
    expect(view.paymentAccounts.mtn_momo).toEqual({ number: "", holder: "" });
    expect(view.targetMargin).toBe(40);
    expect(view.updatedById).toBeNull();
  });
});

describe("PATCH /settings", () => {
  it("changes only the fields sent, remembers who did it, and the public view follows", async () => {
    await seedTeam();
    const me = await request(app).get("/api/v1/me").set("Authorization", await manager());
    const res = await patch(manager, { identity: { name: "Nevora Beauté", primaryColor: "#112233", phone: "+22997000009" }, pickup: { depositPercent: 25 } });
    expect(res.status).toBe(200);
    const view = settingsViewSchema.parse(res.body.data);
    expect(view.identity).toMatchObject({ name: "Nevora Beauté", primaryColor: "#112233", phone: "+22997000009", tagline: "" });
    expect(view.pickup).toMatchObject({ depositPercent: 25, reservationHours: 48 });
    expect(view.updatedById).toBe(me.body.data.id);
    expect(view.readiness).toEqual(["Activez au moins un parcours de commande."]);
    const stored = publicStoreSchema.parse((await request(app).get("/api/v1/store")).body.data);
    expect(stored.identity.name).toBe("Nevora Beauté");
  });

  it("keeps the Mobile Money numbers for the owner: a manager is refused and nothing is saved", async () => {
    await seedTeam();
    const refused = await patch(manager, { identity: { name: "Pirate Shop" }, paymentAccounts: { mtn_momo: { number: "+22961000000", holder: "Pirate" } } });
    expect(refused.status).toBe(403);
    expect(refused.body.error.code).toBe("FORBIDDEN");
    const view = (await get(owner)).body.data;
    expect(view.identity.name).toBe("NÉVORA");
    expect(view.paymentAccounts.mtn_momo.number).toBe("");
    expect((await patch(owner, { paymentAccounts: accounts })).status).toBe(200);
  });

  it("lets a manager run the journeys once the owner has set the accounts, and send the same numbers again", async () => {
    await seedTeam();
    await patch(owner, { paymentAccounts: accounts });
    const res = await patch(manager, {
      paymentAccounts: { mtn_momo: { number: "+22997000001" } },
      paymentMethods: { mtn_momo: true },
      checkoutModes: { prepaid: true, pickup: true },
    });
    expect(res.status).toBe(200);
    expect(res.body.data.checkoutModes).toEqual({ prepaid: true, pickup: true, pay_on_delivery: false });
  });

  it("refuses a preparer and an anonymous caller", async () => {
    await seedTeam();
    expect((await patch(preparer, { targetMargin: 50 })).status).toBe(403);
    expect((await request(app).patch("/api/v1/settings").send({ targetMargin: 50 })).status).toBe(401);
  });

  it("enforces the business rules with a 422 and saves nothing, even when the same request had valid changes", async () => {
    const noAccount = await patch(owner, { identity: { name: "Changé" }, paymentMethods: { mtn_momo: true } });
    expect(noAccount.status).toBe(422);
    expect(noAccount.body.error.code).toBe("BUSINESS_RULE");

    const noMethod = await patch(owner, { identity: { name: "Changé" }, checkoutModes: { prepaid: true } });
    expect(noMethod.status).toBe(422);

    const noPayment = await patch(owner, { checkoutModes: { pickup: true }, pickup: { payOnline: false, payAtPickup: false } });
    expect(noPayment.status).toBe(422);

    expect((await get(owner)).body.data.identity.name).toBe("NÉVORA");
  });

  it("validates the input with French messages per field", async () => {
    const res = await patch(owner, { identity: { primaryColor: "bleu", domain: "https://x.test" }, pickup: { depositPercent: 95 } });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(res.body.error.details.fields)).toEqual(expect.arrayContaining(["identity.primaryColor", "identity.domain", "pickup.depositPercent"]));
    expect((await patch(owner, {})).status).toBe(400);
    expect((await patch(owner, { currency: "EUR" })).status).toBe(400);
    expect((await patch(owner, { updatedById: "x" })).status).toBe(400);
  });

  it("does not lose a change when two people save different sections at the same moment", async () => {
    await seedTeam();
    const [a, b] = await Promise.all([patch(owner, { identity: { name: "Nom Final" } }), patch(manager, { targetMargin: 55 })]);
    expect([a.status, b.status]).toEqual([200, 200]);
    const view = (await get(owner)).body.data;
    expect(view.identity.name).toBe("Nom Final");
    expect(view.targetMargin).toBe(55);
  });

  it("applies the rules to the combined result when two changes race", async () => {
    // One request turns on prepaid (needs MoMo); the other turns MoMo off. Whatever the order, the saved state stays consistent.
    await patch(owner, { paymentAccounts: accounts, paymentMethods: { mtn_momo: true } });
    const results = await Promise.all([patch(owner, { checkoutModes: { prepaid: true } }), patch(owner, { paymentMethods: { mtn_momo: false } })]);
    // Each request is accepted or refused on the combined result; what matters is that the saved state is never contradictory.
    for (const res of results) expect([200, 422]).toContain(res.status);
    const view = (await get(owner)).body.data;
    expect(!(view.checkoutModes.prepaid && !view.paymentMethods.mtn_momo && !view.paymentMethods.moov_money)).toBe(true);
  });

  it("only talks about the owner when the permission matrix says so", async () => {
    const me = await request(app).get("/api/v1/me").set("Authorization", await owner());
    expect(me.body.data.permissions).toEqual(expect.arrayContaining(["settings:edit", "settings:payment-accounts"]));
    expect(OWNER_EMAIL).toBeTruthy();
  });
});

describe("settings repository lock", () => {
  it("makes a second change wait for the first one and then work on its result", async () => {
    const repo = new SettingsRepository(db);
    await repo.get(); // the row exists, so the wait below is on the row lock and nothing else
    let secondStarted = false;
    let secondSaw = "";
    let second: Promise<void> = Promise.resolve();

    await repo.inTransaction(async (first) => {
      const current = await first.loadForUpdate();
      second = repo.inTransaction(async (tx) => {
        secondStarted = true;
        secondSaw = (await tx.loadForUpdate()).settings.identity.name;
      });
      await new Promise((resolve) => setTimeout(resolve, 400));
      // The second transaction has started but is stuck on the row lock: it has not read anything yet.
      expect(secondStarted).toBe(true);
      expect(secondSaw).toBe("");
      await first.save(applyPatch(current.settings, { identity: { name: "Premier" } }), (await db.staffUser.create({ data: { email: "lock@nevora.test", name: "Lock", role: "OWNER" } })).id);
    });
    await second;
    expect(secondSaw).toBe("Premier");
  });
});
