import { Router } from "express";
import type { IdentityGuards } from "@/modules/identity/identity.middleware";
import { validate } from "@/shared/http/middleware";
import type { CustomersController } from "./customers.controller";
import { addressBody, addressParams, addressPatchBody, customerParams, customersQuery, profilePatchBody } from "./customers.dto";

/** `/account` is for the signed-in customer (their own data only); `/customers` is for the team. */
export function customersRoutes(c: CustomersController, guards: IdentityGuards): Router {
  const { authenticate, requireStaff } = guards;
  const router = Router();

  router.get("/account", authenticate, c.account);
  router.patch("/account", authenticate, validate({ body: profilePatchBody }), c.updateProfile);
  router.delete("/account", authenticate, c.erase);
  router.post("/account/addresses", authenticate, validate({ body: addressBody }), c.addAddress);
  router.patch("/account/addresses/:addressId", authenticate, validate({ params: addressParams, body: addressPatchBody }), c.updateAddress);
  router.delete("/account/addresses/:addressId", authenticate, validate({ params: addressParams }), c.deleteAddress);

  router.get("/customers", authenticate, requireStaff("customers:view"), validate({ query: customersQuery }), c.list);
  router.get("/customers/:customerId", authenticate, requireStaff("customers:view"), validate({ params: customerParams }), c.get);
  return router;
}
