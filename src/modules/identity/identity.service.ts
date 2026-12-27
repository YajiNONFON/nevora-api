import type { Logger } from "pino";
import { ConflictError, NotFoundError } from "@/shared/errors";
import { can, permissionsOf, roleLabels, type Permission } from "./domain/permissions";
import { assertNotSelfElevation, assertOwnerRemains, nameFromEmail, normalizeEmail } from "./domain/team.rules";
import type { InviteInput, UpdateMemberInput } from "./identity.dto";
import { isUniqueViolation, type IdentityRepository } from "./identity.repository";
import type { MeView, StaffMember, StaffView } from "./identity.types";
import type { AccessIdentity } from "./token-verifier";

/** `lastLoginAt` is refreshed at most this often, so a busy dashboard does not write on every request. */
const LAST_LOGIN_REFRESH_MS = 5 * 60_000;

export const toView = (member: StaffMember): StaffView => ({
  id: member.id,
  email: member.email,
  name: member.name,
  role: member.role,
  roleLabel: roleLabels[member.role],
  active: member.active,
  joined: member.authUserId !== null,
  lastLoginAt: member.lastLoginAt?.toISOString() ?? null,
  createdAt: member.createdAt.toISOString(),
});

export const toMe = (member: StaffMember): MeView => ({ ...toView(member), permissions: [...permissionsOf(member.role)] });

export class IdentityService {
  constructor(
    private readonly repo: IdentityRepository,
    private readonly options: { bootstrapOwnerEmail?: string | undefined; logger: Logger; now?: () => Date },
  ) {}

  private now(): Date {
    return (this.options.now ?? (() => new Date()))();
  }

  /**
   * Turns a verified identity into a team member, or null when the person is not on the team.
   *  1. Known account: use it (refused when deactivated).
   *  2. Invited by e-mail and never signed in: link the invitation to this account.
   *  3. First ever sign-in of BOOTSTRAP_OWNER_EMAIL while the team is empty: become OWNER.
   */
  async resolveStaff(identity: AccessIdentity): Promise<StaffMember | null> {
    const now = this.now();
    const known = await this.repo.findByAuthUserId(identity.userId);
    if (known) {
      if (!known.active) return null;
      if (!known.lastLoginAt || now.getTime() - known.lastLoginAt.getTime() > LAST_LOGIN_REFRESH_MS) {
        await this.repo.touchLastLogin(known.id, now);
        return { ...known, lastLoginAt: now };
      }
      return known;
    }

    const invited = await this.repo.findByEmail(identity.email);
    if (invited) {
      if (!invited.active || invited.authUserId !== null) return null;
      if (await this.repo.linkAuthUser(invited.id, identity.userId, now)) {
        this.options.logger.info({ staffId: invited.id }, "invitation accepted");
        return { ...invited, authUserId: identity.userId, lastLoginAt: now };
      }
      return null;
    }

    if (this.options.bootstrapOwnerEmail && identity.email === this.options.bootstrapOwnerEmail.toLowerCase()) {
      try {
        const owner = await this.repo.bootstrapOwner(
          { authUserId: identity.userId, email: identity.email, name: identity.name ?? nameFromEmail(identity.email) },
          now,
        );
        if (owner) this.options.logger.warn({ staffId: owner.id }, "first owner created from BOOTSTRAP_OWNER_EMAIL");
        return owner;
      } catch (error) {
        if (isUniqueViolation(error)) return null;
        throw error;
      }
    }
    return null;
  }

  has(member: StaffMember, permission: Permission): boolean {
    return can(member.role, permission);
  }

  async listTeam(): Promise<StaffView[]> {
    return (await this.repo.list()).map(toView);
  }

  async invite(input: InviteInput, actor: StaffMember): Promise<StaffView> {
    const email = normalizeEmail(input.email);
    try {
      const created = await this.repo.create({ email, name: input.name, role: input.role, invitedById: actor.id });
      this.options.logger.info({ staffId: created.id, by: actor.id, role: created.role }, "team member invited");
      return toView(created);
    } catch (error) {
      if (isUniqueViolation(error)) throw new ConflictError("Cette adresse e-mail fait déjà partie de l’équipe.");
      throw error;
    }
  }

  async updateMember(id: string, input: UpdateMemberInput, actor: StaffMember): Promise<StaffView> {
    assertNotSelfElevation(actor.id, id, input);
    const data = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.role !== undefined ? { role: input.role } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    };
    const updated = await this.repo.updateMember(id, data, assertOwnerRemains);
    if (!updated) throw new NotFoundError("Membre introuvable.");
    this.options.logger.info({ staffId: id, by: actor.id, change: Object.keys(data) }, "team member updated");
    return toView(updated);
  }
}
