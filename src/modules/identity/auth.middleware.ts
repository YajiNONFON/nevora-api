import type { RequestHandler } from "express";
import { ForbiddenError, UnauthenticatedError } from "@/shared/errors";
import type { Permission } from "./domain/permissions";
import type { IdentityService } from "./identity.service";
import type { StaffMember } from "./identity.types";
import type { AccessIdentity, TokenVerifier } from "./token-verifier";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by `authenticate`: the verified caller (a customer or a team member). */
      auth?: AccessIdentity;
      /** Set by `requireStaff`: the caller's team record. */
      staff?: StaffMember;
    }
  }
}

/** Requires a valid `Authorization: Bearer <Supabase access token>`. Says nothing about why a token was refused. */
export function authenticate(verify: TokenVerifier): RequestHandler {
  return async (req, _res, next) => {
    const match = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization ?? "");
    if (!match?.[1]) throw new UnauthenticatedError();
    try {
      req.auth = await verify(match[1]);
    } catch {
      throw new UnauthenticatedError("Session invalide ou expirée. Reconnectez-vous.");
    }
    next();
  };
}

/** Requires the authenticated caller to be an active team member, and to hold `permission` when one is given. */
export function requireStaff(service: IdentityService, permission?: Permission): RequestHandler {
  return async (req, _res, next) => {
    if (!req.auth) throw new UnauthenticatedError();
    const staff = await service.resolveStaff(req.auth);
    if (!staff) throw new ForbiddenError("Accès réservé à l’équipe de la boutique.");
    if (permission && !service.has(staff, permission)) throw new ForbiddenError();
    req.staff = staff;
    next();
  };
}
