import request from "supertest";
import { expect } from "vitest";
import type { Express } from "express";
import { loadEnv } from "@/config/env";
import { createLogger } from "@/shared/logger";
import { uuid, type TestKeys } from "../../../../tests/support/tokens";

export const OWNER_EMAIL = "owner@nevora.test";
export const env = loadEnv({ NODE_ENV: "test", BOOTSTRAP_OWNER_EMAIL: OWNER_EMAIL });
export const logger = createLogger(env);

export type Role = "OWNER" | "MANAGER" | "PREPARER";

/** `Authorization` header value for the person number `n` (their Supabase user id is derived from it). */
export const bearerFor = async (keys: TestKeys, n: number, email: string): Promise<string> => `Bearer ${await keys.sign({ sub: uuid(n), email })}`;

export const ownerBearer = (keys: TestKeys): Promise<string> => bearerFor(keys, 1, OWNER_EMAIL);

/** Signs the owner in (creating the account on a fresh database) and invites someone; returns the invitation. */
export async function inviteMember(app: Express, keys: TestKeys, email: string, role: Role, name = "Invité"): Promise<{ id: string }> {
  const res = await request(app).post("/api/v1/team").set("Authorization", await ownerBearer(keys)).send({ email, name, role });
  expect(res.status).toBe(201);
  return res.body.data as { id: string };
}
