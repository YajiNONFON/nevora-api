import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "@/app";
import { loadEnv } from "@/config/env";
import { assertOwnerRemains } from "@/modules/identity/domain/team.rules";
import { IdentityRepository } from "@/modules/identity/identity.repository";
import { createIdentityModule } from "@/modules/identity/identity.routes";
import { BusinessRuleError } from "@/shared/errors";
import { createDb, type Db } from "@/shared/db/prisma";
import { createLogger } from "@/shared/logger";
import { TEST_DATABASE_URL } from "./helpers/test-db";
import { createTestKeys, uuid, type TestKeys } from "./helpers/tokens";

const OWNER_EMAIL = "owner@nevora.test";
const env = loadEnv({ NODE_ENV: "test", BOOTSTRAP_OWNER_EMAIL: OWNER_EMAIL });
const logger = createLogger(env);

let db: Db;
let keys: TestKeys;
let app: ReturnType<typeof createApp>;

const bearer = async (n: number, email: string) => `Bearer ${await keys.sign({ sub: uuid(n), email })}`;
const owner = () => bearer(1, OWNER_EMAIL);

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

/** Signs the owner in (creating the account) and invites someone, returning the invitation. */
async function invite(email: string, role: "OWNER" | "MANAGER" | "PREPARER", name = "Invité") {
  const res = await request(app).post("/api/v1/team").set("Authorization", await owner()).send({ email, name, role });
  expect(res.status).toBe(201);
  return res.body.data as { id: string };
}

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
    expect(res.body.data).toMatchObject({ email: OWNER_EMAIL, role: "OWNER", roleLabel: "Propriétaire", active: true, joined: true });
    expect(res.body.data.permissions).toEqual(["orders:view", "payments:confirm", "stock:edit", "pricing:edit", "team:manage"]);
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
    const results = await Promise.allSettled([
      repo.updateMember(a.id, { active: false }, assertOwnerRemains),
      repo.updateMember(b.id, { active: false }, assertOwnerRemains),
    ]);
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
