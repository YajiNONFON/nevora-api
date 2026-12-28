import { createRemoteJWKSet, decodeProtectedHeader, jwtVerify, type CryptoKey, type JWTVerifyGetKey, type KeyObject } from "jose";
import { z } from "zod";
import type { Env } from "@/config/env";

/** Who the token says the caller is. The token proves identity only; what the person may do is decided from our own tables. */
export interface AccessIdentity {
  /** Supabase Auth user id (the `sub` claim). */
  userId: string;
  /** Lower-cased e-mail address. */
  email: string;
  /** Display name given at sign-up, when there is one. */
  name?: string;
}

export type TokenVerifier = (token: string) => Promise<AccessIdentity>;

type Key = CryptoKey | KeyObject | Uint8Array | JWTVerifyGetKey;

const claimsSchema = z.object({
  sub: z.uuid(),
  email: z.email(),
  role: z.literal("authenticated"),
  is_anonymous: z.boolean().optional(),
  user_metadata: z.object({ full_name: z.string().optional(), name: z.string().optional() }).passthrough().optional(),
});

export interface VerifierOptions {
  /** Expected `iss`, e.g. https://abc.supabase.co/auth/v1 */
  issuer: string;
  audience?: string;
  /** Verifies asymmetric tokens (ES256 / RS256). */
  asymmetricKey: Key;
  /** Legacy projects only: shared secret for HS256 tokens. */
  hmacSecret?: Uint8Array;
}

/**
 * Verifies the signature, issuer, audience and expiry of a Supabase access token.
 * The algorithm comes from our configuration, never from the token: `none` and an HS256 token signed with a public key are refused.
 */
export function createTokenVerifier({ issuer, audience = "authenticated", asymmetricKey, hmacSecret }: VerifierOptions): TokenVerifier {
  return async (token) => {
    const { alg } = decodeProtectedHeader(token);
    const useSecret = alg === "HS256" && hmacSecret !== undefined;
    const { payload } = await jwtVerify(token, (useSecret ? hmacSecret : asymmetricKey) as never, {
      issuer,
      audience,
      algorithms: useSecret ? ["HS256"] : ["ES256", "RS256"],
    });
    const claims = claimsSchema.parse(payload);
    if (claims.is_anonymous) throw new Error("anonymous sessions are not accepted");
    const name = claims.user_metadata?.full_name ?? claims.user_metadata?.name;
    return { userId: claims.sub, email: claims.email.toLowerCase(), ...(name ? { name } : {}) };
  };
}

export function createTokenVerifierFromEnv(env: Pick<Env, "SUPABASE_URL" | "SUPABASE_JWT_SECRET">): TokenVerifier {
  if (!env.SUPABASE_URL) throw new Error("SUPABASE_URL is required to verify tokens");
  const base = `${env.SUPABASE_URL.replace(/\/$/, "")}/auth/v1`;
  return createTokenVerifier({
    issuer: base,
    asymmetricKey: createRemoteJWKSet(new URL(`${base}/.well-known/jwks.json`), { cooldownDuration: 30_000, cacheMaxAge: 10 * 60_000 }),
    ...(env.SUPABASE_JWT_SECRET ? { hmacSecret: new TextEncoder().encode(env.SUPABASE_JWT_SECRET) } : {}),
  });
}
