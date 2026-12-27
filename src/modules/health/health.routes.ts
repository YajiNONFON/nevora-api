import { Router } from "express";
import type { Env } from "@/config/env";
import { ok } from "@/shared/http/response";

export interface ReadinessCheck {
  name: string;
  /** Resolves when the dependency answers, rejects otherwise. */
  run: () => Promise<void>;
}

/** Liveness (`/health`: the process runs) and readiness (`/ready`: its dependencies answer). */
export function healthRoutes(env: Pick<Env, "COMMIT_SHA">, checks: ReadinessCheck[]): Router {
  const router = Router();

  router.get("/health", (_req, res) => {
    res.json(ok({ status: "ok", version: env.COMMIT_SHA, uptimeSeconds: Math.round(process.uptime()), time: new Date().toISOString() }));
  });

  router.get("/ready", async (_req, res) => {
    const results = await Promise.all(
      checks.map(async (check) => {
        try {
          await check.run();
          return [check.name, "up"] as const;
        } catch {
          return [check.name, "down"] as const;
        }
      }),
    );
    const allUp = results.every(([, state]) => state === "up");
    res.status(allUp ? 200 : 503).json(ok({ status: allUp ? "ready" : "degraded", checks: Object.fromEntries(results) }));
  });

  return router;
}
