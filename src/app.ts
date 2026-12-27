import cors from "cors";
import express, { type Express, type Router } from "express";
import { rateLimit } from "express-rate-limit";
import helmet from "helmet";
import type { Logger } from "pino";
import type { Env } from "@/config/env";
import { healthRoutes, type ReadinessCheck } from "@/modules/health/health.routes";
import { AppError } from "@/shared/errors";
import { errorHandler, notFound, requestLogger } from "@/shared/http/middleware";

export interface AppDeps {
  env: Env;
  logger: Logger;
  readiness?: ReadinessCheck[];
  /** Feature modules (M01…), each mounted under /api/v1. */
  modules?: Router[];
  /** Overridable so tests can exercise the limiter with small numbers. */
  rateLimit?: { windowMs: number; limit: number };
}

export const API_PREFIX = "/api/v1";

export function createApp({ env, logger, readiness = [], modules = [], rateLimit: limits = { windowMs: 60_000, limit: 300 } }: AppDeps): Express {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", env.TRUST_PROXY);

  app.use(requestLogger(logger));
  app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
  app.use(
    cors({
      // Only the storefront and dashboard origins listed in CORS_ORIGINS get CORS headers; everyone else gets none.
      origin: (origin, callback) => callback(null, origin !== undefined && env.CORS_ORIGINS.includes(origin)),
      methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
      allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key", "X-Request-Id"],
      exposedHeaders: ["X-Request-Id"],
      maxAge: 600,
    }),
  );
  app.use(
    rateLimit({
      windowMs: limits.windowMs,
      limit: limits.limit,
      standardHeaders: "draft-7",
      legacyHeaders: false,
      handler: () => {
        throw new AppError("RATE_LIMITED", 429, "Trop de requêtes. Réessayez dans une minute.");
      },
    }),
  );
  app.use(express.json({ limit: "100kb" }));

  app.use(API_PREFIX, healthRoutes(env, readiness));
  for (const module of modules) app.use(API_PREFIX, module);

  app.use(notFound);
  app.use(errorHandler(logger));
  return app;
}
