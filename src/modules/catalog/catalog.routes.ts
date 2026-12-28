import { Router } from "express";
import type { IdentityGuards } from "@/modules/identity/identity.middleware";
import { validate } from "@/shared/http/middleware";
import type { CatalogController } from "./catalog.controller";
import {
  changeStatusBody,
  createCategoryBody,
  createProductBody,
  createVariantBody,
  idParams,
  productSlugParams,
  publicProductsQuery,
  staffProductsQuery,
  updateCategoryBody,
  updateProductBody,
  updateVariantBody,
  variantParams,
} from "./catalog.dto";

/** Route declarations only. `/catalog/*` is public (the storefront); the rest is for the team. */
export function catalogRoutes(c: CatalogController, guards: IdentityGuards): Router {
  const { authenticate, requireStaff } = guards;
  const team = [authenticate, requireStaff("catalog:edit")];
  const router = Router();

  router.get("/catalog/categories", c.publicCategories);
  router.get("/catalog/products", validate({ query: publicProductsQuery }), c.publicProducts);
  router.get("/catalog/products/:slug", validate({ params: productSlugParams }), c.publicProduct);

  router.post("/uploads/signature", ...team, c.uploadSignature);

  router.get("/categories", ...team, c.categories);
  router.post("/categories", ...team, validate({ body: createCategoryBody }), c.createCategory);
  router.patch("/categories/:id", ...team, validate({ params: idParams, body: updateCategoryBody }), c.updateCategory);
  router.delete("/categories/:id", ...team, validate({ params: idParams }), c.deleteCategory);

  router.get("/products", ...team, validate({ query: staffProductsQuery }), c.products);
  router.post("/products", ...team, validate({ body: createProductBody }), c.createProduct);
  router.get("/products/:id", ...team, validate({ params: idParams }), c.product);
  router.patch("/products/:id", ...team, validate({ params: idParams, body: updateProductBody }), c.updateProduct);
  router.post("/products/:id/status", ...team, validate({ params: idParams, body: changeStatusBody }), c.changeStatus);
  router.post("/products/:id/variants", ...team, validate({ params: idParams, body: createVariantBody }), c.addVariant);
  router.patch("/products/:id/variants/:variantId", ...team, validate({ params: variantParams, body: updateVariantBody }), c.updateVariant);
  return router;
}
