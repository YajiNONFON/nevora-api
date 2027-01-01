import type { Router } from "express";
import { CustomersController } from "./customers.controller";
import { CustomersRepository } from "./customers.repository";
import { customersRoutes } from "./customers.routes";
import { CustomersService } from "./customers.service";
import type { CustomersDeps } from "./customers.types";

export interface CustomersModule {
  router: Router;
  /** Orders call `findOrCreateGuest`, `claimGuest` and `canonicalId`. */
  service: CustomersService;
}

export function createCustomersModule(deps: CustomersDeps): CustomersModule {
  const service = new CustomersService(new CustomersRepository(deps.db), { logger: deps.logger, now: deps.now ?? (() => new Date()) });
  return { router: customersRoutes(new CustomersController(service), deps.identity), service };
}
