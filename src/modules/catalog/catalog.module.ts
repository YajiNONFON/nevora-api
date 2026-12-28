import type { Router } from "express";
import { CatalogController } from "./catalog.controller";
import { CloudinarySigner, type UploadSigner } from "./catalog.uploads";
import type { ImageSources } from "./domain/catalog.rules";
import { CatalogRepository } from "./catalog.repository";
import { catalogRoutes } from "./catalog.routes";
import { CatalogService } from "./catalog.service";
import type { CatalogDeps } from "./catalog.types";

export interface CatalogModule {
  router: Router;
  service: CatalogService;
}

/** Photos come from the shop's Cloudinary cloud, plus any CDN listed in IMAGE_HOSTS. */
export function imageSourcesFrom(env: CatalogDeps["env"]): ImageSources {
  return { cloudName: env.CLOUDINARY_CLOUD_NAME, extraHosts: env.IMAGE_HOSTS };
}

export function uploadSignerFrom(env: CatalogDeps["env"]): UploadSigner | null {
  if (!env.CLOUDINARY_CLOUD_NAME || !env.CLOUDINARY_API_KEY || !env.CLOUDINARY_API_SECRET) return null;
  return new CloudinarySigner({ cloudName: env.CLOUDINARY_CLOUD_NAME, apiKey: env.CLOUDINARY_API_KEY, apiSecret: env.CLOUDINARY_API_SECRET });
}

/** Composition of the module. Other modules read the catalogue through `service` (inventory, checkout, orders). */
export function createCatalogModule(deps: CatalogDeps): CatalogModule {
  const service = new CatalogService(new CatalogRepository(deps.db), { imageSources: imageSourcesFrom(deps.env), uploads: uploadSignerFrom(deps.env), logger: deps.logger });
  return { router: catalogRoutes(new CatalogController(service), deps.identity), service };
}
