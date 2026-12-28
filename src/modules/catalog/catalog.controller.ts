import type { Request, Response } from "express";
import { UnauthenticatedError } from "@/shared/errors";
import { ok } from "@/shared/http/response";
import type {
  CreateCategoryInput,
  CreateProductInput,
  CreateVariantInput,
  PublicProductsQuery,
  StaffProductsQuery,
  UpdateCategoryInput,
  UpdateProductInput,
  UpdateVariantInput,
} from "./catalog.dto";
import type { CatalogService } from "./catalog.service";
import type { ProductStatus } from "./domain/catalog.entity";

const body = <T>(req: Request): T => req.validated.body as T;
const query = <T>(req: Request): T => req.validated.query as T;
const params = <T>(req: Request): T => req.validated.params as T;

/** HTTP only: read the request, call the service, shape the response. */
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  private actor(req: Request) {
    if (!req.staff) throw new UnauthenticatedError();
    return req.staff;
  }

  /** The storefront reads these on every page: let browsers and the CDN keep them for a minute. */
  private publicly(res: Response): void {
    res.set("Cache-Control", "public, max-age=60");
  }

  /* Public */

  publicCategories = async (_req: Request, res: Response): Promise<void> => {
    this.publicly(res);
    res.json(ok(await this.service.listPublicCategories()));
  };

  publicProducts = async (req: Request, res: Response): Promise<void> => {
    this.publicly(res);
    const { items, meta } = await this.service.listPublicProducts(query<PublicProductsQuery>(req));
    res.json(ok(items, meta));
  };

  publicProduct = async (req: Request, res: Response): Promise<void> => {
    this.publicly(res);
    res.json(ok(await this.service.getPublicProduct(params<{ slug: string }>(req).slug)));
  };

  /* Team: photos */

  uploadSignature = (_req: Request, res: Response): void => {
    // A signature is single-use material: never keep it in a cache.
    res.set("Cache-Control", "no-store");
    res.json(ok(this.service.createUploadSignature()));
  };

  /* Team: categories */

  categories = async (_req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.listCategories()));
  };

  createCategory = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(ok(await this.service.createCategory(body<CreateCategoryInput>(req))));
  };

  updateCategory = async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.updateCategory(params<{ id: string }>(req).id, body<UpdateCategoryInput>(req))));
  };

  deleteCategory = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteCategory(params<{ id: string }>(req).id);
    res.status(204).end();
  };

  /* Team: products */

  products = async (req: Request, res: Response): Promise<void> => {
    const { items, meta } = await this.service.listProducts(query<StaffProductsQuery>(req));
    res.json(ok(items, meta));
  };

  product = async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.getProduct(params<{ id: string }>(req).id)));
  };

  createProduct = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(ok(await this.service.createProduct(body<CreateProductInput>(req), this.actor(req))));
  };

  updateProduct = async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.updateProduct(params<{ id: string }>(req).id, body<UpdateProductInput>(req), this.actor(req))));
  };

  changeStatus = async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.changeStatus(params<{ id: string }>(req).id, body<{ status: ProductStatus }>(req).status, this.actor(req))));
  };

  addVariant = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(ok(await this.service.addVariant(params<{ id: string }>(req).id, body<CreateVariantInput>(req))));
  };

  updateVariant = async (req: Request, res: Response): Promise<void> => {
    const { id, variantId } = params<{ id: string; variantId: string }>(req);
    res.json(ok(await this.service.updateVariant(id, variantId, body<UpdateVariantInput>(req))));
  };
}
