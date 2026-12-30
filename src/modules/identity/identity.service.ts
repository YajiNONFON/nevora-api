import type { Logger } from "pino";
import { linkToAccount, recordLogin, type StaffMember } from "./domain/staff.entity";
import { MemberAlreadyExistsError, MemberNotFoundError } from "./domain/staff.errors";
import { can, type Permission } from "./domain/staff.permissions";
import {
  assertNotSelfChange,
  assertOwnerRemains,
  canAcceptInvitation,
  canBootstrapOwner,
  nameFromEmail,
  normalizeEmail,
  shouldRefreshLastLogin,
} from "./domain/staff.rules";
import type { InviteInput, UpdateMemberInput } from "./identity.dto";
import { toView } from "./identity.mappers";
import { isUniqueViolation, type IdentityRepository } from "./identity.repository";
import type { AccessIdentity } from "./identity.token-verifier";
import type { StaffView } from "./identity.types";

/** Use cases of the identity module. Orchestrates the repository and the domain rules; holds no rule of its own. */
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
   *  2. Invited by e-mail and never signed in: bind the invitation to this account.
   *  3. First sign-in of the bootstrap e-mail while the team is empty: become OWNER.
   */
  async resolveStaff(identity: AccessIdentity): Promise<StaffMember | null> {
    const now = this.now();

    const known = await this.repo.findByAuthUserId(identity.userId);
    if (known) {
      if (!known.active) return null;
      if (!shouldRefreshLastLogin(known.lastLoginAt, now)) return known;
      await this.repo.touchLastLogin(known.id, now);
      return recordLogin(known, now);
    }

    const invited = await this.repo.findByEmail(identity.email);
    if (invited) {
      // Already bound: to this very account (a simultaneous request got there first) or to another one (refused).
      if (invited.authUserId) return this.boundToThisAccount(identity);
      if (!canAcceptInvitation(invited)) return null;
      if (!(await this.repo.linkAuthUser(invited.id, identity.userId, now))) return this.boundToThisAccount(identity);
      this.options.logger.info({ staffId: invited.id }, "invitation accepted");
      return linkToAccount(invited, identity.userId, now);
    }

    return this.bootstrapOwner(identity, now);
  }

  private async bootstrapOwner(identity: AccessIdentity, now: Date): Promise<StaffMember | null> {
    const bootstrapEmail = this.options.bootstrapOwnerEmail;
    try {
      const owner = await this.repo.inTeamLock(async (tx) => {
        if (!canBootstrapOwner({ email: identity.email, bootstrapEmail, teamSize: await tx.count() })) return null;
        return tx.create({ authUserId: identity.userId, email: identity.email, name: identity.name ?? nameFromEmail(identity.email), role: "OWNER", lastLoginAt: now });
      });
      if (owner) this.options.logger.warn({ staffId: owner.id }, "first owner created from BOOTSTRAP_OWNER_EMAIL");
      // Not created: either this person is not the owner, or a simultaneous request of theirs just created it.
      return owner ?? (await this.boundToThisAccount(identity));
    } catch (error) {
      if (isUniqueViolation(error)) return this.boundToThisAccount(identity);
      throw error;
    }
  }

  /**
   * Two requests of the same person can arrive together on their very first login (a page that loads several things at once).
   * One of them binds the account; the others must not be told "not on the team": they look again and find it.
   * Someone else's account (a different Supabase user with the same e-mail) is still refused, because we search by this user id.
   */
  private async boundToThisAccount(identity: AccessIdentity): Promise<StaffMember | null> {
    const member = await this.repo.findByAuthUserId(identity.userId);
    return member?.active ? member : null;
  }

  has(member: StaffMember, permission: Permission): boolean {
    return can(member.role, permission);
  }

  async listTeam(): Promise<StaffView[]> {
    return (await this.repo.list()).map(toView);
  }

  async invite(input: InviteInput, actor: StaffMember): Promise<StaffView> {
    try {
      const created = await this.repo.create({ email: normalizeEmail(input.email), name: input.name, role: input.role, invitedById: actor.id });
      this.options.logger.info({ staffId: created.id, by: actor.id, role: created.role }, "team member invited");
      return toView(created);
    } catch (error) {
      if (isUniqueViolation(error)) throw new MemberAlreadyExistsError();
      throw error;
    }
  }

  async updateMember(id: string, input: UpdateMemberInput, actor: StaffMember): Promise<StaffView> {
    assertNotSelfChange(actor.id, id, input);
    const data = {
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.role !== undefined ? { role: input.role } : {}),
      ...(input.active !== undefined ? { active: input.active } : {}),
    };
    const updated = await this.repo.inTeamLock(async (tx) => {
      if (!(await tx.findById(id))) throw new MemberNotFoundError();
      const member = await tx.update(id, data);
      assertOwnerRemains(await tx.countActiveOwners());
      return member;
    });
    this.options.logger.info({ staffId: id, by: actor.id, change: Object.keys(data) }, "team member updated");
    return toView(updated);
  }
}
