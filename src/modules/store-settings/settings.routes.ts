import { Router } from "express";
import type { IdentityGuards } from "@/modules/identity/identity.middleware";
import { validate } from "@/shared/http/middleware";
import type { SettingsController } from "./settings.controller";
import { updateSettingsBody } from "./settings.dto";

/** Route declarations only. `/store` is public (the storefront); `/settings` is for the team. */
export function settingsRoutes(controller: SettingsController, guards: IdentityGuards): Router {
  const { authenticate, requireStaff } = guards;
  const router = Router();
  router.get("/store", controller.getPublic);
  router.get("/settings", authenticate, requireStaff("settings:edit"), controller.get);
  router.patch("/settings", authenticate, requireStaff("settings:edit"), validate({ body: updateSettingsBody }), controller.update);
  return router;
}
