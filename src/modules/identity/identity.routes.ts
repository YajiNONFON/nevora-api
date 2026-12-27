import { Router } from "express";
import type { Logger } from "pino";
import type { Env } from "@/config/env";
import type { Db } from "@/shared/db/prisma";
import { validate } from "@/shared/http/middleware";
import { authenticate, requireStaff } from "./auth.middleware";
import { IdentityController } from "./identity.controller";
import { inviteBody, memberParams, updateMemberBody } from "./identity.dto";
import { IdentityRepository } from "./identity.repository";
import { IdentityService } from "./identity.service";
import type { TokenVerifier } from "./token-verifier";

export interface IdentityModule {
  router: Router;
  /** Reused by the other modules to protect their own routes. */
  service: IdentityService;
  authenticate: ReturnType<typeof authenticate>;
  requireStaff: (permission?: Parameters<typeof requireStaff>[1]) => ReturnType<typeof requireStaff>;
}

export function createIdentityModule(deps: { db: Db; verify: TokenVerifier; env: Pick<Env, "BOOTSTRAP_OWNER_EMAIL">; logger: Logger; now?: () => Date }): IdentityModule {
  const service = new IdentityService(new IdentityRepository(deps.db), {
    bootstrapOwnerEmail: deps.env.BOOTSTRAP_OWNER_EMAIL,
    logger: deps.logger,
    ...(deps.now ? { now: deps.now } : {}),
  });
  const controller = new IdentityController(service);
  const auth = authenticate(deps.verify);
  const staff = (permission?: Parameters<typeof requireStaff>[1]) => requireStaff(service, permission);

  const router = Router();
  router.get("/me", auth, staff(), controller.me);
  router.get("/team", auth, staff("team:manage"), controller.list);
  router.post("/team", auth, staff("team:manage"), validate({ body: inviteBody }), controller.invite);
  router.patch("/team/:id", auth, staff("team:manage"), validate({ params: memberParams, body: updateMemberBody }), controller.update);

  return { router, service, authenticate: auth, requireStaff: staff };
}
