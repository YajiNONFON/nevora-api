import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { createDb, type Db } from "@/shared/db/prisma";
import { BusinessRuleError } from "@/shared/errors";
import { TEST_DATABASE_URL } from "../../../../tests/support/test-db";
import { createTestKeys, uuid, type TestKeys } from "../../../../tests/support/tokens";
import { assertOwnerRemains } from "../domain/staff.rules";
import { meViewSchema, staffViewSchema } from "../identity.dto";
import { createIdentityModule } from "../identity.module";
import { IdentityRepository } from "../identity.repository";
import { OWNER_EMAIL, bearerFor, env, inviteMember, logger, ownerBearer, type Role } from "./identity.fixtures";

let db: Db;
let keys: TestKeys;
let app: ReturnType<typeof createApp>;

const bearer = (n: number, email: string) => bearerFor(keys, n, email);
const owner = () => ownerBearer(keys);
const invite = (email: string, role: Role, name?: string) => inviteMember(app, keys, email, role, name);

beforeAll(async () => {
  db = createDb(TEST_DATABASE_URL);
  keys = await createTestKeys();
  const identity = createIdentityModule({ db, verify: keys.verify, env, logger });
  app = createApp({ env, logger, modules: [identity.router] });
});

beforeEach(async () => {
  await db.staffUser.deleteMany();
});

afterAll(async () => {
  await db.$disconnect();
});

describe("authentication", () => {
  it("refuses a missing, malformed or expired token", async () => {
    expect((await request(app).get("/api/v1/me")).status).toBe(401);
    expect((await request(app).get("/api/v1/me").set("Authorization", "Bearer nope")).status).toBe(401);
    expect((await request(app).get("/api/v1/me").set("Authorization", "Basic abc")).status).toBe(401);
    const expired = await keys.sign({ sub: uuid(1), email: OWNER_EMAIL }, { expiresIn: -60 });
    const res = await request(app).get("/api/v1/me").set("Authorization", `Bearer ${expired}`);
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe("UNAUTHENTICATED");
  });

  it("refuses a signed-in person who is not on the team, and stores nothing about them", async () => {
    const res = await request(app).get("/api/v1/me").set("Authorization", await bearer(9, "customer@example.com"));
    expect(res.status).toBe(403);
    expect(await db.staffUser.count()).toBe(0);
  });
});

describe("first owner", () => {
  it("is created when BOOTSTRAP_OWNER_EMAIL signs in on an empty team", async () => {
    const res = await request(app).get("/api/v1/me").set("Authorization", await owner());
    expect(res.status).toBe(200);
    expect(meViewSchema.parse(res.body.data)).toMatchObject({ email: OWNER_EMAIL, role: "OWNER", roleLabel: "Propriétaire", active: true, joined: true });
    expect(res.body.data.permissions).toEqual(["orders:view", "payments:confirm", "stock:edit", "pricing:edit", "catalog:edit", "customers:view", "settings:edit", "settings:payment-accounts", "team:manage"]);
  });

  it("answers every request of the owner's very first login, even when they arrive together", async () => {
    const header = await owner();
    const results = await Promise.all(Array.from({ length: 8 }, () => request(app).get("/api/v1/me").set("Authorization", header)));
    expect(results.map((res) => res.status)).toEqual(Array(8).fill(200));
    expect(await db.staffUser.count()).toBe(1);
  });

  it("answers every request of an invited person's very first login, and still refuses another account with the same e-mail", async () => {
    await invite("manager@nevora.test", "MANAGER");
    const header = await bearer(2, "manager@nevora.test");
    const results = await Promise.all(Array.from({ length: 8 }, () => request(app).get("/api/v1/me").set("Authorization", header)));
    expect(results.map((res) => res.status)).toEqual(Array(8).fill(200));
    const intruder = await request(app).get("/api/v1/me").set("Authorization", await bearer(7, "manager@nevora.test"));
    expect(intruder.status).toBe(403);
  });

  it("is created only once", async () => {
    await request(app).get("/api/v1/me").set("Authorization", await owner());
    const again = await request(app).get("/api/v1/me").set("Authorization", await bearer(2, OWNER_EMAIL));
    expect(again.status).toBe(403);
    expect(await db.staffUser.count()).toBe(1);
  });

  it("does not make anyone else an owner", async () => {
    expect((await request(app).get("/api/v1/me").set("Authorization", await bearer(3, "intruder@example.com"))).status).toBe(403);
  });

  it("survives two simultaneous first sign-ins", async () => {
    const [a, b] = await Promise.all([
      request(app).get("/api/v1/me").set("Authorization", await owner()),
      request(app).get("/api/v1/me").set("Authorization", await bearer(2, OWNER_EMAIL)),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 403]);
    expect(await db.staffUser.count()).toBe(1);
  });
});

describe("team invitations", () => {
  it("links an invitation to the account that signs in with the same e-mail", async () => {
    await invite("Awa.Koffi@Example.com", "MANAGER", "Awa Koffi");
    const before = await request(app).get("/api/v1/team").set("Authorization", await owner());
    for (const row of before.body.data) staffViewSchema.parse(row);
    expect(before.body.data.find((m: { email: string }) => m.email === "awa.koffi@example.com")).toMatchObject({ joined: false, role: "MANAGER" });

    const me = await request(app).get("/api/v1/me").set("Authorization", await bearer(2, "awa.koffi@example.com"));
    expect(me.status).toBe(200);
    expect(me.body.data).toMatchObject({ role: "MANAGER", joined: true });
    expect(me.body.data.permissions).not.toContain("team:manage");
  });

  it("cannot be taken over by a second account with the same e-mail", async () => {
    await invite("awa@example.com", "MANAGER");
    await request(app).get("/api/v1/me").set("Authorization", await bearer(2, "awa@example.com"));
    const thief = await request(app).get("/api/v1/me").set("Authorization", await bearer(3, "awa@example.com"));
    expect(thief.status).toBe(403);
  });

  it("refuses a duplicate invitation and invalid input", async () => {
    await invite("awa@example.com", "MANAGER");
    const auth = await owner();
    expect((await request(app).post("/api/v1/team").set("Authorization", auth).send({ email: "AWA@example.com", name: "Awa", role: "PREPARER" })).status).toBe(409);
    const bad = await request(app).post("/api/v1/team").set("Authorization", auth).send({ email: "nope", name: "A", role: "BOSS" });
    expect(bad.status).toBe(400);
    expect(Object.keys(bad.body.error.details.fields).sort()).toEqual(["email", "name", "role"]);
  });
});

describe("permissions on routes", () => {
  it("keeps the team routes for owners", async () => {
    await invite("manager@example.com", "MANAGER");
    await invite("prep@example.com", "PREPARER");
    const manager = await bearer(2, "manager@example.com");
    const preparer = await bearer(3, "prep@example.com");
    for (const auth of [manager, preparer]) {
      expect((await request(app).get("/api/v1/me").set("Authorization", auth)).status).toBe(200);
      expect((await request(app).get("/api/v1/team").set("Authorization", auth)).status).toBe(403);
      expect((await request(app).post("/api/v1/team").set("Authorization", auth).send({ email: "x@example.com", name: "Xx", role: "OWNER" })).status).toBe(403);
    }
  });
});

describe("changing a member", () => {
  it("changes role and deactivates, and a deactivated member is locked out at once", async () => {
    const member = await invite("awa@example.com", "PREPARER");
    const awa = await bearer(2, "awa@example.com");
    expect((await request(app).get("/api/v1/me").set("Authorization", awa)).status).toBe(200);

    const promoted = await request(app).patch(`/api/v1/team/${member.id}`).set("Authorization", await owner()).send({ role: "MANAGER" });
    expect(promoted.body.data.role).toBe("MANAGER");

    await request(app).patch(`/api/v1/team/${member.id}`).set("Authorization", await owner()).send({ active: false });
    expect((await request(app).get("/api/v1/me").set("Authorization", awa)).status).toBe(403);

    await request(app).patch(`/api/v1/team/${member.id}`).set("Authorization", await owner()).send({ active: true });
    expect((await request(app).get("/api/v1/me").set("Authorization", awa)).status).toBe(200);
  });

  it("refuses to change your own role or access", async () => {
    const me = await request(app).get("/api/v1/me").set("Authorization", await owner());
    const res = await request(app).patch(`/api/v1/team/${me.body.data.id}`).set("Authorization", await owner()).send({ role: "PREPARER" });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe("BUSINESS_RULE");
    expect((await db.staffUser.findUniqueOrThrow({ where: { id: me.body.data.id } })).role).toBe("OWNER");
  });

  it("never lets two owners remove each other at the same time (through the API)", async () => {
    const second = await invite("owner2@example.com", "OWNER");
    const first = await request(app).get("/api/v1/me").set("Authorization", await owner());
    const owner2Auth = await bearer(2, "owner2@example.com");
    await request(app).get("/api/v1/me").set("Authorization", owner2Auth);

    const [a, b] = await Promise.all([
      request(app).patch(`/api/v1/team/${second.id}`).set("Authorization", await owner()).send({ active: false }),
      request(app).patch(`/api/v1/team/${first.body.data.id}`).set("Authorization", owner2Auth).send({ active: false }),
    ]);
    // Depending on timing the loser is refused as a deactivated caller (403) or by the last-owner rule (422).
    const statuses = [a.status, b.status].sort();
    expect(statuses[0]).toBe(200);
    expect([403, 422]).toContain(statuses[1]);
    expect(await db.staffUser.count({ where: { role: "OWNER", active: true } })).toBe(1);
  });

  it("enforces the last-owner rule under the team lock, whatever the timing", async () => {
    const a = await db.staffUser.create({ data: { email: "a@example.com", name: "A", role: "OWNER" } });
    const b = await db.staffUser.create({ data: { email: "b@example.com", name: "B", role: "OWNER" } });
    const repo = new IdentityRepository(db);
    const deactivate = (id: string) =>
      repo.inTeamLock(async (tx) => {
        await tx.update(id, { active: false });
        assertOwnerRemains(await tx.countActiveOwners());
      });
    const results = await Promise.allSettled([deactivate(a.id), deactivate(b.id)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(rejected.reason).toBeInstanceOf(BusinessRuleError);
    expect(await db.staffUser.count({ where: { role: "OWNER", active: true } })).toBe(1);
  });

  it("answers 404 for an unknown member and 400 for a bad id or empty change", async () => {
    const auth = await owner();
    expect((await request(app).patch(`/api/v1/team/${uuid(77)}`).set("Authorization", auth).send({ name: "Zed" })).status).toBe(404);
    expect((await request(app).patch("/api/v1/team/abc").set("Authorization", auth).send({ name: "Zed" })).status).toBe(400);
    expect((await request(app).patch(`/api/v1/team/${uuid(77)}`).set("Authorization", auth).send({})).status).toBe(400);
  });
});
