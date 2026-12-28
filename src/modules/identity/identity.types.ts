import type { Logger } from "pino";
import type { Env } from "@/config/env";
import type { Db } from "@/shared/db/prisma";
import type { Permission, Role } from "./domain/staff.permissions";
import type { TokenVerifier } from "./identity.token-verifier";

/** What the API returns about a team member (shape checked by `staffViewSchema`). */
export interface StaffView {
  id: string;
  email: string;
  name: string;
  role: Role;
  roleLabel: string;
  active: boolean;
  /** False until the invited person signs in for the first time. */
  joined: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface MeView extends StaffView {
  permissions: Permission[];
}

export interface IdentityDeps {
  db: Db;
  verify: TokenVerifier;
  env: Pick<Env, "BOOTSTRAP_OWNER_EMAIL">;
  logger: Logger;
  now?: () => Date;
}
