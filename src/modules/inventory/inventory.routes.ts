import { Router } from "express";
import type { IdentityGuards } from "@/modules/identity/identity.middleware";
import { validate } from "@/shared/http/middleware";
import type { InventoryController } from "./inventory.controller";
import { availabilityQuery, movementBody, movementsQuery, stockListQuery, thresholdBody, variantParams } from "./inventory.dto";

/** Route declarations only. `/catalog/availability` is public; `/stock` is for the team; `/jobs` is for the scheduler. */
export function inventoryRoutes(c: InventoryController, guards: IdentityGuards): Router {
  const { authenticate, requireStaff } = guards;
  const team = [authenticate, requireStaff("stock:edit")];
  const router = Router();

  router.get("/catalog/availability", validate({ query: availabilityQuery }), c.availability);

  router.get("/stock", ...team, validate({ query: stockListQuery }), c.list);
  router.get("/stock/:variantId", ...team, validate({ params: variantParams }), c.get);
  router.patch("/stock/:variantId", ...team, validate({ params: variantParams, body: thresholdBody }), c.setThreshold);
  router.get("/stock/:variantId/movements", ...team, validate({ params: variantParams, query: movementsQuery }), c.movements);
  router.post("/stock/:variantId/movements", ...team, validate({ params: variantParams, body: movementBody }), c.record);

  router.post("/jobs/expire-reservations", c.expireReservations);
  return router;
}
