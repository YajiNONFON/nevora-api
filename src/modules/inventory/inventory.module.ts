import type { Router } from "express";
import { InventoryController } from "./inventory.controller";
import { InventoryRepository } from "./inventory.repository";
import { inventoryRoutes } from "./inventory.routes";
import { InventoryService } from "./inventory.service";
import type { InventoryDeps } from "./inventory.types";

export interface InventoryModule {
  router: Router;
  service: InventoryService;
}

/** Composition of the module. Checkout and orders call `service.reserve / release / convertToSale`. */
export function createInventoryModule(deps: InventoryDeps): InventoryModule {
  const service = new InventoryService(new InventoryRepository(deps.db), { logger: deps.logger, now: deps.now ?? (() => new Date()) });
  return { router: inventoryRoutes(new InventoryController(service, deps.env.CRON_SECRET), deps.identity), service };
}
