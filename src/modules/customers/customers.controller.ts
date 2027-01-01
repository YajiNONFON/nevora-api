import type { Request, Response } from "express";
import { UnauthenticatedError } from "@/shared/errors";
import { ok } from "@/shared/http/response";
import type { AddressInput, AddressPatch, CustomersQuery, ProfilePatch } from "./customers.dto";
import type { CustomersService } from "./customers.service";

const body = <T>(req: Request): T => req.validated.body as T;
const query = <T>(req: Request): T => req.validated.query as T;
const param = (req: Request, name: string): string => (req.validated.params as Record<string, string>)[name]!;

/** HTTP only: read the request, call the service, shape the response. */
export class CustomersController {
  constructor(private readonly service: CustomersService) {}

  private who(req: Request) {
    if (!req.auth) throw new UnauthenticatedError();
    return req.auth;
  }

  account = async (req: Request, res: Response): Promise<void> => {
    res.set("Cache-Control", "no-store");
    res.json(ok(await this.service.getAccount(this.who(req))));
  };

  updateProfile = async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.updateProfile(this.who(req), body<ProfilePatch>(req))));
  };

  erase = async (req: Request, res: Response): Promise<void> => {
    await this.service.eraseAccount(this.who(req));
    res.status(204).end();
  };

  addAddress = async (req: Request, res: Response): Promise<void> => {
    res.status(201).json(ok(await this.service.addAddress(this.who(req), body<AddressInput>(req))));
  };

  updateAddress = async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.updateAddress(this.who(req), param(req, "addressId"), body<AddressPatch>(req))));
  };

  deleteAddress = async (req: Request, res: Response): Promise<void> => {
    await this.service.deleteAddress(this.who(req), param(req, "addressId"));
    res.status(204).end();
  };

  list = async (req: Request, res: Response): Promise<void> => {
    const { items, meta } = await this.service.list(query<CustomersQuery>(req));
    res.json(ok(items, meta));
  };

  get = async (req: Request, res: Response): Promise<void> => {
    res.json(ok(await this.service.get(param(req, "customerId"))));
  };
}
