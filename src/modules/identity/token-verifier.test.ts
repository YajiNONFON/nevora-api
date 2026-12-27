import { SignJWT, generateKeyPair } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { ISSUER, createTestKeys, uuid, type TestKeys } from "../../../tests/helpers/tokens";
import { createTokenVerifier } from "./token-verifier";

let keys: TestKeys;
beforeAll(async () => {
  keys = await createTestKeys();
});

describe("token verifier", () => {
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
