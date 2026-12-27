import { describe, expect, it } from "vitest";
import { loadEnv } from "./env";

describe("loadEnv", () => {
  it("applies safe defaults", () => {
    const env = loadEnv({});
    expect(env).toMatchObject({ NODE_ENV: "development", PORT: 4000, LOG_LEVEL: "info", CORS_ORIGINS: [], TRUST_PROXY: 0, COMMIT_SHA: "dev" });
  });

  it("parses the list of allowed origins", () => {
    const env = loadEnv({ CORS_ORIGINS: "http://localhost:3000, https://nevora.example " });
    expect(env.CORS_ORIGINS).toEqual(["http://localhost:3000", "https://nevora.example"]);
  });

  it("refuses to start with a broken configuration", () => {
    expect(() => loadEnv({ PORT: "abc" })).toThrow(/Invalid environment: PORT/);
    expect(() => loadEnv({ NODE_ENV: "staging" })).toThrow(/NODE_ENV/);
    expect(() => loadEnv({ CORS_ORIGINS: "not-a-url" })).toThrow(/CORS_ORIGINS/);
  });
});
