import type { Router } from "express";
import { IdentityController } from "./identity.controller";
import { createGuards, type IdentityGuards } from "./identity.middleware";
import { IdentityRepository } from "./identity.repository";
import { identityRoutes } from "./identity.routes";
import { IdentityService } from "./identity.service";
import type { IdentityDeps } from "./identity.types";

export interface IdentityModule extends IdentityGuards {
  router: Router;
  service: IdentityService;
}

/** Composition of the module: builds the layers and wires them together. The other modules import `authenticate` and `requireStaff` from here. */
export function createIdentityModule(deps: IdentityDeps): IdentityModule {
  const service = new IdentityService(new IdentityRepository(deps.db), {
    bootstrapOwnerEmail: deps.env.BOOTSTRAP_OWNER_EMAIL,
    logger: deps.logger,
    ...(deps.now ? { now: deps.now } : {}),
  });
  const guards = createGuards(deps.verify, service);
  return { router: identityRoutes(new IdentityController(service), guards), service, ...guards };
}
