import { Router } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { createApp } from "@/app";
import { loadEnv } from "@/config/env";
import { BusinessRuleError, ConflictError, ForbiddenError } from "@/shared/errors";
import { validate } from "@/shared/http/middleware";
import { ok } from "@/shared/http/response";
import { createLogger } from "@/shared/logger";

const env = loadEnv({ NODE_ENV: "test", CORS_ORIGINS: "http://localhost:3000", COMMIT_SHA: "abc1234" });
const logger = createLogger(env);

/** A throw-away module that exercises every error path through the real middleware chain. */
function probe(): Router {
  const router = Router();
  router.post(
    "/probe/validate",
    validate({ body: z.object({ name: z.string().min(2), quantity: z.number().int().min(1) }), query: z.object({ page: z.coerce.number().int().min(1).default(1) }) }),
    (req, res) => res.json(ok({ body: req.validated.body, query: req.validated.query })),
  );
  router.get("/probe/business", () => {
    throw new BusinessRuleError("Stock insuffisant.", { productId: "p01" });
  });
  router.get("/probe/conflict", () => {
    throw new ConflictError("Déjà existant.");
  });
  router.get("/probe/forbidden", () => {
    throw new ForbiddenError();
  });
  router.get("/probe/bug", () => {
    throw new Error("database password is hunter2");
  });
  router.get("/probe/async-bug", async () => {
    await Promise.resolve();
    throw new Error("boom");
  });
  return router;
}

const app = (overrides: Parameters<typeof createApp>[0] extends infer D ? Partial<D> : never = {}) => createApp({ env, logger, modules: [probe()], ...overrides });

describe("health", () => {
  it("answers liveness with the build commit", async () => {
    const res = await request(app()).get("/api/v1/health");
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ status: "ok", version: "abc1234" });
  });

  it("is ready when nothing is registered, and degraded when a dependency is down", async () => {
    expect((await request(app()).get("/api/v1/ready")).status).toBe(200);
    const down = await request(
      app({
        readiness: [
          { name: "database", run: async () => Promise.reject(new Error("no connection")) },
          { name: "cache", run: async () => {} },
        ],
      }),
    ).get("/api/v1/ready");
    expect(down.status).toBe(503);
    expect(down.body.data).toEqual({ status: "degraded", checks: { database: "down", cache: "up" } });
    expect(JSON.stringify(down.body)).not.toContain("no connection");
  });
});

describe("request id", () => {
  it("generates one and returns it in header and errors", async () => {
    const res = await request(app()).get("/api/v1/nothing");
    const id = res.headers["x-request-id"];
    expect(id).toMatch(/^[\w-]{8,64}$/);
    expect(res.body.error.requestId).toBe(id);
  });

  it("reuses a sane id from the caller and replaces a hostile one", async () => {
    expect((await request(app()).get("/api/v1/health").set("X-Request-Id", "front-12345678")).headers["x-request-id"]).toBe("front-12345678");
    const hostile = await request(app()).get("/api/v1/health").set("X-Request-Id", "bad id <script>alert(1)</script>");
    expect(hostile.headers["x-request-id"]).not.toContain("script");
  });
});

describe("error envelope", () => {
  it("returns JSON 404 for unknown routes", async () => {
    const res = await request(app()).get("/api/v1/nothing");
    expect(res.status).toBe(404);
    expect(res.body.error).toMatchObject({ code: "NOT_FOUND" });
  });

  it("maps business errors to their status and keeps details", async () => {
    const business = await request(app()).get("/api/v1/probe/business");
    expect(business.status).toBe(422);
    expect(business.body.error).toMatchObject({ code: "BUSINESS_RULE", message: "Stock insuffisant.", details: { productId: "p01" } });
    expect((await request(app()).get("/api/v1/probe/conflict")).status).toBe(409);
    expect((await request(app()).get("/api/v1/probe/forbidden")).status).toBe(403);
  });

  it("never leaks the message of an unexpected error", async () => {
    for (const path of ["/api/v1/probe/bug", "/api/v1/probe/async-bug"]) {
      const res = await request(app()).get(path);
      expect(res.status).toBe(500);
      expect(res.body.error.code).toBe("INTERNAL_ERROR");
      expect(JSON.stringify(res.body)).not.toMatch(/hunter2|boom|stack/);
    }
  });

  it("rejects malformed and oversized JSON cleanly", async () => {
    const bad = await request(app()).post("/api/v1/probe/validate").set("Content-Type", "application/json").send("{oops");
    expect(bad.status).toBe(400);
    expect(bad.body.error.code).toBe("VALIDATION_ERROR");
    const big = await request(app()).post("/api/v1/probe/validate").send({ name: "x".repeat(200_000), quantity: 1 });
    expect(big.status).toBe(413);
    expect(big.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });
});

describe("validate()", () => {
  it("passes parsed, typed data to the handler and applies defaults", async () => {
    const res = await request(app()).post("/api/v1/probe/validate").send({ name: "Awa", quantity: 2, injected: "ignored" });
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual({ body: { name: "Awa", quantity: 2 }, query: { page: 1 } });
  });

  it("reports every invalid field, in French, with its path", async () => {
    const res = await request(app()).post("/api/v1/probe/validate?page=0").send({ name: "A", quantity: 0 });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe("VALIDATION_ERROR");
    expect(Object.keys(res.body.error.details.fields).sort()).toEqual(["name", "quantity", "query.page"]);
    expect(res.body.error.details.fields.name).toMatch(/[a-zé]/i);
  });
});

describe("security", () => {
  it("sets security headers and hides the framework", async () => {
    const res = await request(app()).get("/api/v1/health");
    expect(res.headers["x-powered-by"]).toBeUndefined();
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["strict-transport-security"]).toBeDefined();
  });

  it("allows only the configured browser origins", async () => {
    const allowed = await request(app()).get("/api/v1/health").set("Origin", "http://localhost:3000");
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    const denied = await request(app()).get("/api/v1/health").set("Origin", "https://evil.example");
    expect(denied.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("answers CORS preflight for the allowed origin", async () => {
    const res = await request(app()).options("/api/v1/probe/validate").set("Origin", "http://localhost:3000").set("Access-Control-Request-Method", "POST");
    expect(res.status).toBe(204);
    expect(res.headers["access-control-allow-methods"]).toContain("POST");
  });

  it("rate limits with the standard error body", async () => {
    const limited = app({ rateLimit: { windowMs: 60_000, limit: 2 } });
    await request(limited).get("/api/v1/health");
    await request(limited).get("/api/v1/health");
    const res = await request(limited).get("/api/v1/health");
    expect(res.status).toBe(429);
    expect(res.body.error.code).toBe("RATE_LIMITED");
  });
});
