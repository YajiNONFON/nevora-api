import type { Request, Response } from "express";
import { UnauthenticatedError } from "@/shared/errors";
import { ok } from "@/shared/http/response";
import type { SettingsPatch } from "./domain/settings.entity";
import type { SettingsService } from "./settings.service";

/** HTTP only: read the request, call the service, shape the response. */
export class SettingsController {
  constructor(private readonly service: SettingsService) {}

  getPublic = async (_req: Request, res: Response): Promise<void> => {
    // The storefront reads this on every page: let browsers and the CDN keep it for a minute.
    res.set("Cache-Control", "public, max-age=60");
    res.json(ok(await this.service.getPublic()));
  };

  get = async (_req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.getForTeam()));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    if (!req.staff) throw new UnauthenticatedError();
    res.json(ok(await this.service.update(req.validated.body as SettingsPatch, req.staff)));
  };
}
