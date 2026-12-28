import { describe, expect, it } from "vitest";
import { loadEnv } from "./env";

describe("loadEnv", () => {
  it("applies safe defaults", () => {
    const env = loadEnv({ NODE_ENV: "test" });
    expect(env).toMatchObject({ NODE_ENV: "test", PORT: 4000, LOG_LEVEL: "info", CORS_ORIGINS: [], TRUST_PROXY: 0, COMMIT_SHA: "dev" });
  });

  it("parses the list of allowed origins", () => {
    const env = loadEnv({ NODE_ENV: "test", CORS_ORIGINS: "http://localhost:3000, https://nevora.example " });
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:3000", "https://nevora.example"]);
  });

  it("refuses to start with a broken configuration", () => {
    expect(() => loadEnv({ NODE_ENV: "test", PORT: "abc" })).toThrow(/Invalid environment: PORT/);
    expect(() => loadEnv({ NODE_ENV: "staging" })).toThrow(/NODE_ENV/);
    expect(() => loadEnv({ NODE_ENV: "test", CORS_ORIGINS: "not-a-url" })).toThrow(/CORS_ORIGINS/);
  });

  it("requires the database and Supabase outside of tests", () => {
    expect(() => loadEnv({ NODE_ENV: "production" })).toThrow(/DATABASE_URL.*SUPABASE_URL|SUPABASE_URL/);
    const env = loadEnv({ NODE_ENV: "production", DATABASE_URL: "postgresql://u:p@h:5432/db", SUPABASE_URL: "https://abc.supabase.co", CLOUDINARY_CLOUD_NAME: "demo-shop", BOOTSTRAP_OWNER_EMAIL: "owner@example.com" });
    expect(env.BOOTSTRAP_OWNER_EMAIL).toBe("owner@example.com");
  });

  it("requires the Cloudinary cloud name outside of tests, and the API key and secret together", () => {
    const production = { NODE_ENV: "production", DATABASE_URL: "postgresql://u:p@h:5432/db", SUPABASE_URL: "https://abc.supabase.co" };
    expect(() => loadEnv(production)).toThrow(/CLOUDINARY_CLOUD_NAME/);
    expect(() => loadEnv({ ...production, CLOUDINARY_CLOUD_NAME: "demo-shop" })).not.toThrow();
    expect(() => loadEnv({ ...production, CLOUDINARY_CLOUD_NAME: "demo-shop", CLOUDINARY_API_KEY: "123456789012345" })).toThrow(/CLOUDINARY_API_SECRET/);
    expect(() => loadEnv({ ...production, CLOUDINARY_CLOUD_NAME: "demo-shop", CLOUDINARY_API_KEY: "123456789012345", CLOUDINARY_API_SECRET: "very-secret-value" })).not.toThrow();
    expect(() => loadEnv({ NODE_ENV: "test", CLOUDINARY_CLOUD_NAME: "bad name!" })).toThrow(/CLOUDINARY_CLOUD_NAME/);
  });

  it("treats an empty value as not set", () => {
    const env = loadEnv({ NODE_ENV: "test", SUPABASE_JWT_SECRET: "", BOOTSTRAP_OWNER_EMAIL: "" });
    expect(env.SUPABASE_JWT_SECRET).toBeUndefined();
    expect(env.BOOTSTRAP_OWNER_EMAIL).toBeUndefined();
  });
});
