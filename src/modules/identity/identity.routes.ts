import { Router } from "express";
import { validate } from "@/shared/http/middleware";
import type { IdentityController } from "./identity.controller";
import { inviteBody, memberParams, updateMemberBody } from "./identity.dto";
import type { IdentityGuards } from "./identity.middleware";

/** Route declarations only: which path, which guard, which validation, which controller method. */
export function identityRoutes(controller: IdentityController, guards: IdentityGuards): Router {
  const { authenticate, requireStaff } = guards;
  const router = Router();
  router.get("/me", authenticate, requireStaff(), controller.me);
  router.get("/team", authenticate, requireStaff("team:manage"), controller.list);
  router.post("/team", authenticate, requireStaff("team:manage"), validate({ body: inviteBody }), controller.invite);
  router.patch("/team/:id", authenticate, requireStaff("team:manage"), validate({ params: memberParams, body: updateMemberBody }), controller.update);
  return router;
}
