import type { Request, Response } from "express";
import { UnauthenticatedError } from "@/shared/errors";
import { ok } from "@/shared/http/response";
import type { InviteInput, UpdateMemberInput } from "./identity.dto";
import { toMe } from "./identity.mappers";
import type { IdentityService } from "./identity.service";

/** HTTP only: read the request, call the service, shape the response. */
export class IdentityController {
  constructor(private readonly service: IdentityService) {}

  private actor(req: Request) {
    if (!req.staff) throw new UnauthenticatedError();
    return req.staff;
  }

  me = (req: Request, res: Response): void => {
    res.json(ok(toMe(this.actor(req))));
  };

  list = async (_req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.listTeam()));
  };

  invite = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(ok(await this.service.invite(req.validated.body as InviteInput, this.actor(req))));
  };

  update = async (req: Request, res: Response): Promise<void> => {
    const { id } = req.validated.params as { id: string };
    res.json(ok(await this.service.updateMember(id, req.validated.body as UpdateMemberInput, this.actor(req))));
  };
}
