import { createApp } from "@/app";
import { loadEnv } from "@/config/env";
import { createLogger } from "@/shared/logger";

const env = loadEnv();
const logger = createLogger(env);
const app = createApp({ env, logger });

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT, env: env.NODE_ENV }, "nevora-api listening"));

/** Render sends SIGTERM on every deploy: finish in-flight requests, then exit. */
function shutdown(signal: string) {
  logger.info({ signal }, "shutting down");
  server.close((error) => process.exit(error ? 1 : 0));
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
