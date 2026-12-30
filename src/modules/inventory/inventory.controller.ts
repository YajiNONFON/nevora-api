import { createHash, timingSafeEqual } from "node:crypto";
import type { Request, Response } from "express";
import { UnauthenticatedError } from "@/shared/errors";
import { ok } from "@/shared/http/response";
import { JobsNotConfiguredError } from "./domain/inventory.errors";
import type { MovementInput, StockListQuery, ThresholdInput } from "./inventory.dto";
import type { InventoryService } from "./inventory.service";

const body = <T>(req: Request): T => req.validated.body as T;
const query = <T>(req: Request): T => req.validated.query as T;
const variantId = (req: Request): string => (req.validated.params as { variantId: string }).variantId;

const digest = (value: string): Buffer => createHash("sha256").update(value).digest();

/** HTTP only: read the request, call the service, shape the response. */
export class InventoryController {
  constructor(
    private readonly service: InventoryService,
    private readonly cronSecret: string | undefined,
  ) {}

  private actor(req: Request) {
    if (!req.staff) throw new UnauthenticatedError();
    return req.staff;
  }

  availability = async (req: Request, res: Response): Promise<void> => {
    // Availability changes with every order: keep it very fresh.
    res.set("Cache-Control", "public, max-age=15");
    res.json(ok(await this.service.availability(query<{ variantIds: string[] }>(req).variantIds)));
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const { items, meta } = await this.service.listStock(query<StockListQuery>(req));
    res.json(ok(items, meta));
  };

  get = async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.getStock(variantId(req))));
  };

  movements = async (req: Request, res: Response): Promise<void> => {
    const { items, meta } = await this.service.listMovements(variantId(req), query<{ page: number; limit: number }>(req));
    res.json(ok(items, meta));
  };

  record = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(ok(await this.service.recordMovement(variantId(req), body<MovementInput>(req), this.actor(req))));
  };

  setThreshold = async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.setThreshold(variantId(req), body<ThresholdInput>(req))));
  };

  /** For the scheduler (cron-job.org, Render cron…): proves itself with a shared secret, not with a user session. */
  expireReservations = async (req: Request, res: Response): Promise<void> => {
    if (!this.cronSecret) throw new JobsNotConfiguredError();
    const sent = req.get("x-cron-secret") ?? "";
    if (!timingSafeEqual(digest(sent), digest(this.cronSecret))) throw new UnauthenticatedError();
    res.set("Cache-Control", "no-store");
    res.json(ok({ expired: await this.service.expireDue() }));
  };
}
