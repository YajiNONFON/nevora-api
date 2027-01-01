import { createApp } from "@/app";
import { loadEnv } from "@/config/env";
import { createCatalogModule } from "@/modules/catalog/catalog.module";
import { createCartCheckoutModule } from "@/modules/cart-checkout/cart-checkout.module";
import { createCustomersModule } from "@/modules/customers/customers.module";
import { createInventoryModule } from "@/modules/inventory/inventory.module";
import { createStoreSettingsModule } from "@/modules/store-settings/settings.module";
import { createIdentityModule } from "@/modules/identity/identity.module";
import { createTokenVerifierFromEnv } from "@/modules/identity/identity.token-verifier";
import { createDb } from "@/shared/db/prisma";
import { createLogger } from "@/shared/logger";

const env = loadEnv();
const logger = createLogger(env);
const db = createDb(env.DATABASE_URL as string);
const identity = createIdentityModule({ db, verify: createTokenVerifierFromEnv(env), env, logger });
const settings = createStoreSettingsModule({ db, identity, logger });
const catalog = createCatalogModule({ db, identity, env, logger });
const inventory = createInventoryModule({ db, identity, env, logger });

const customers = createCustomersModule({ db, identity, logger });
const cartCheckout = createCartCheckoutModule({ catalog: catalog.service, inventory: inventory.service, logger });

const app = createApp({
  env,
  logger,
  readiness: [{ name: "database", run: async () => void (await db.$queryRaw`SELECT 1`) }],
  modules: [identity.router, settings.router, catalog.router, inventory.router, cartCheckout.router, customers.router],
});

const server = app.listen(env.PORT, () => logger.info({ port: env.PORT, env: env.NODE_ENV }, "nevora-api listening"));

/** Render sends SIGTERM on every deploy: finish in-flight requests, then close the database and exit. */
function shutdown(signal: string) {
  logger.info({ signal }, "shutting down");
  server.close(async (error) => {
    await db.$disconnect();
    process.exit(error ? 1 : 0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
