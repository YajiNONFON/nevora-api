import { SignJWT, exportJWK, generateKeyPair, type CryptoKey } from "jose";
import { createTokenVerifier, type TokenVerifier } from "@/modules/identity/identity.token-verifier";

export const ISSUER = "https://test.supabase.co/auth/v1";

export interface TestKeys {
  privateKey: CryptoKey;
  publicKey: CryptoKey;
  verify: TokenVerifier;
  sign: (claims?: Partial<Claims>, options?: SignOptions) => Promise<string>;
}

interface Claims {
  sub: string;
  email: string | undefined;
  role: string;
  is_anonymous: boolean;
  user_metadata: Record<string, unknown>;
}

interface SignOptions {
  issuer?: string;
  audience?: string;
  expiresIn?: string | number;
  key?: CryptoKey;
}

export const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

/** A throw-away signing key and a verifier that trusts it, so tests never need Supabase. */
export async function createTestKeys(): Promise<TestKeys> {
  const { privateKey, publicKey } = await generateKeyPair("ES256");
  const verify = createTokenVerifier({ issuer: ISSUER, asymmetricKey: publicKey });
  const sign: TestKeys["sign"] = (claims = {}, options = {}) => {
    const payload = { sub: uuid(1), email: "user@example.com", role: "authenticated", ...claims };
    return new SignJWT(payload as never)
      .setProtectedHeader({ alg: "ES256" })
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience(options.audience ?? "authenticated")
      .setIssuedAt()
      .setExpirationTime(options.expiresIn ?? "1h")
      .sign(options.key ?? privateKey);
  };
  return { privateKey, publicKey, verify, sign };
}

export { exportJWK };
