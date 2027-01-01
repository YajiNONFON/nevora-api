import { SignJWT, generateKeyPair } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { ISSUER, createTestKeys, uuid, type TestKeys } from "../../../../tests/support/tokens";
import { hasJoined, linkToAccount, recordLogin, type StaffMember } from "../domain/staff.entity";
import { LastOwnerError, SelfChangeError } from "../domain/staff.errors";
import { PERMISSIONS, ROLES, can, permissionsOf } from "../domain/staff.permissions";
import {
  LAST_LOGIN_REFRESH_MS,
  assertNotSelfChange,
  assertOwnerRemains,
  canAcceptInvitation,
  canBootstrapOwner,
  nameFromEmail,
  normalizeEmail,
  shouldRefreshLastLogin,
} from "../domain/staff.rules";
import { createTokenVerifier } from "../identity.token-verifier";

const member = (overrides: Partial<StaffMember> = {}): StaffMember => ({
  id: uuid(10),
  authUserId: null,
  email: "awa@example.com",
  name: "Awa",
  role: "MANAGER",
  active: true,
  invitedById: null,
  lastLoginAt: null,
  createdAt: new Date("2026-12-27T08:00:00Z"),
  ...overrides,
});

describe("permissions", () => {
  it("gives the owner everything", () => {
    expect(permissionsOf("OWNER")).toEqual(PERMISSIONS);
  });

  it("keeps team management for the owner only", () => {
    expect(can("MANAGER", "team:manage")).toBe(false);
    expect(can("PREPARER", "team:manage")).toBe(false);
  });

  it("lets the manager run the shop but not the team", () => {
    for (const permission of ["orders:view", "payments:confirm", "stock:edit", "pricing:edit", "catalog:edit", "customers:view", "settings:edit"] as const) expect(can("MANAGER", permission)).toBe(true);
  });

  it("keeps the Mobile Money receiving numbers for the owner only", () => {
    expect(can("OWNER", "settings:payment-accounts")).toBe(true);
    expect(can("MANAGER", "settings:payment-accounts")).toBe(false);
    expect(can("PREPARER", "settings:edit")).toBe(false);
  });

  it("lets the preparer only see orders", () => {
    expect(permissionsOf("PREPARER")).toEqual(["orders:view"]);
    expect(ROLES).toHaveLength(3);
  });
});

describe("team rules", () => {
  it("forbids changing your own role or access, but not your name", () => {
    expect(() => assertNotSelfChange("a", "a", { role: "MANAGER" })).toThrow(SelfChangeError);
    expect(() => assertNotSelfChange("a", "a", { active: false })).toThrow(SelfChangeError);
    expect(() => assertNotSelfChange("a", "a", { name: "Awa" })).not.toThrow();
    expect(() => assertNotSelfChange("a", "b", { role: "MANAGER" })).not.toThrow();
  });

  it("keeps at least one active owner", () => {
    expect(() => assertOwnerRemains(0)).toThrow(LastOwnerError);
    expect(() => assertOwnerRemains(1)).not.toThrow();
  });

  it("accepts an invitation once, for an active member", () => {
    expect(canAcceptInvitation(member())).toBe(true);
    expect(canAcceptInvitation(member({ authUserId: uuid(2) }))).toBe(false);
    expect(canAcceptInvitation(member({ active: false }))).toBe(false);
  });

  it("creates the first owner only for the configured e-mail and an empty team", () => {
    const base = { email: "Owner@Nevora.test", bootstrapEmail: "owner@nevora.test", teamSize: 0 };
    expect(canBootstrapOwner(base)).toBe(true);
    expect(canBootstrapOwner({ ...base, teamSize: 1 })).toBe(false);
    expect(canBootstrapOwner({ ...base, email: "other@nevora.test" })).toBe(false);
    expect(canBootstrapOwner({ ...base, bootstrapEmail: undefined })).toBe(false);
  });

  it("refreshes the last login at most every few minutes", () => {
    const now = new Date("2026-12-27T09:00:00Z");
    expect(shouldRefreshLastLogin(null, now)).toBe(true);
    expect(shouldRefreshLastLogin(new Date(now.getTime() - LAST_LOGIN_REFRESH_MS - 1), now)).toBe(true);
    expect(shouldRefreshLastLogin(new Date(now.getTime() - 60_000), now)).toBe(false);
  });

  it("normalises e-mails and builds a display name", () => {
    expect(normalizeEmail("  Awa.Koffi@Example.COM ")).toBe("awa.koffi@example.com");
    expect(nameFromEmail("awa.koffi@example.com")).toBe("Awa Koffi");
    expect(nameFromEmail("@example.com")).toBe("Propriétaire");
  });
});

describe("staff entity", () => {
  it("binds an invitation to an account and records logins", () => {
    const now = new Date("2026-12-27T09:00:00Z");
    const joined = linkToAccount(member(), uuid(2), now);
    expect(hasJoined(member())).toBe(false);
    expect(hasJoined(joined)).toBe(true);
    expect(joined.lastLoginAt).toEqual(now);
    expect(recordLogin(joined, new Date("2026-12-27T10:00:00Z")).lastLoginAt).toEqual(new Date("2026-12-27T10:00:00Z"));
  });
});

describe("token verifier", () => {
  let keys: TestKeys;
  beforeAll(async () => {
    keys = await createTestKeys();
  });

  it("accepts a valid token and lower-cases the e-mail", async () => {
    const identity = await keys.verify(await keys.sign({ sub: uuid(5), email: "Awa@Example.com", user_metadata: { full_name: "Awa Koffi" } }));
    expect(identity).toEqual({ userId: uuid(5), email: "awa@example.com", name: "Awa Koffi" });
  });

  it("refuses an expired token", async () => {
    await expect(keys.verify(await keys.sign({}, { expiresIn: -60 }))).rejects.toThrow();
  });

  it("refuses another issuer or audience", async () => {
    await expect(keys.verify(await keys.sign({}, { issuer: "https://evil.example/auth/v1" }))).rejects.toThrow();
    await expect(keys.verify(await keys.sign({}, { audience: "anon" }))).rejects.toThrow();
  });

  it("refuses a token signed with another key", async () => {
    const other = await generateKeyPair("ES256");
    await expect(keys.verify(await keys.sign({}, { key: other.privateKey }))).rejects.toThrow();
  });

  it("refuses unsigned tokens", async () => {
    const header = Buffer.from(JSON.stringify({ alg: "none", typ: "JWT" })).toString("base64url");
    const payload = Buffer.from(JSON.stringify({ sub: uuid(1), email: "a@b.co", role: "authenticated", aud: "authenticated", iss: ISSUER, exp: 9999999999 })).toString("base64url");
    await expect(keys.verify(`${header}.${payload}.`)).rejects.toThrow();
    await expect(keys.verify("not-a-token")).rejects.toThrow();
  });

  it("refuses tokens that are not a signed-in person", async () => {
    await expect(keys.verify(await keys.sign({ is_anonymous: true }))).rejects.toThrow();
    await expect(keys.verify(await keys.sign({ role: "service_role" }))).rejects.toThrow();
    await expect(keys.verify(await keys.sign({ email: undefined }))).rejects.toThrow();
    await expect(keys.verify(await keys.sign({ sub: "not-a-uuid" }))).rejects.toThrow();
  });

  describe("legacy HS256 secret", () => {
    const secret = new TextEncoder().encode("a-legacy-shared-secret-of-32-chars!");
    const hs = (key: Uint8Array) =>
      new SignJWT({ sub: uuid(2), email: "legacy@example.com", role: "authenticated" })
        .setProtectedHeader({ alg: "HS256" })
        .setIssuer(ISSUER)
        .setAudience("authenticated")
        .setExpirationTime("1h")
        .sign(key);

    it("is accepted only when a secret is configured", async () => {
      const withSecret = createTokenVerifier({ issuer: ISSUER, asymmetricKey: keys.publicKey, hmacSecret: secret });
      expect((await withSecret(await hs(secret))).email).toBe("legacy@example.com");
      await expect(keys.verify(await hs(secret))).rejects.toThrow();
    });

    it("refuses a wrong secret", async () => {
      const withSecret = createTokenVerifier({ issuer: ISSUER, asymmetricKey: keys.publicKey, hmacSecret: secret });
      await expect(withSecret(await hs(new TextEncoder().encode("another-secret-another-secret-123")))).rejects.toThrow();
    });
  });
});
