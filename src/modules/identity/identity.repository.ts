import { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/shared/db/prisma";
import type { Role } from "./domain/permissions";
import type { StaffMember } from "./identity.types";

type Tx = Prisma.TransactionClient;

/** Arbitrary constant: the lock that serialises every change to who is on the team. */
const TEAM_LOCK = 4_220_001;

export class IdentityRepository {
  constructor(private readonly db: Db) {}

  findByAuthUserId(authUserId: string): Promise<StaffMember | null> {
    return this.db.staffUser.findUnique({ where: { authUserId } });
  }

  findByEmail(email: string): Promise<StaffMember | null> {
    return this.db.staffUser.findUnique({ where: { email } });
  }

  findById(id: string): Promise<StaffMember | null> {
    return this.db.staffUser.findUnique({ where: { id } });
  }

  list(): Promise<StaffMember[]> {
    return this.db.staffUser.findMany({ orderBy: [{ createdAt: "asc" }, { email: "asc" }] });
  }

  /** Links an invitation to the account that signs in. Returns false if someone linked it first. */
  async linkAuthUser(id: string, authUserId: string, now: Date): Promise<boolean> {
    const { count } = await this.db.staffUser.updateMany({ where: { id, authUserId: null, active: true }, data: { authUserId, lastLoginAt: now } });
    return count === 1;
  }

  async touchLastLogin(id: string, now: Date): Promise<void> {
    await this.db.staffUser.update({ where: { id }, data: { lastLoginAt: now } });
  }

  /**
   * Creates the first owner, only if the team is still empty. Serialised with every other team change,
   * so two simultaneous first sign-ins cannot both become owner.
   */
  bootstrapOwner(input: { authUserId: string; email: string; name: string }, now: Date): Promise<StaffMember | null> {
    return this.db.$transaction(async (tx) => {
      await this.lockTeam(tx);
      if ((await tx.staffUser.count()) > 0) return null;
      return tx.staffUser.create({ data: { ...input, role: "OWNER", lastLoginAt: now } });
    });
  }

  create(input: { email: string; name: string; role: Role; invitedById: string }): Promise<StaffMember> {
    return this.db.staffUser.create({ data: input });
  }

  /**
   * Applies a change and checks the invariant "at least one active owner" in the same transaction,
   * under the team lock. `check` receives the number of active owners after the change and may throw.
   */
  updateMember(
    id: string,
    data: { name?: string; role?: Role; active?: boolean },
    check: (activeOwnersAfter: number) => void,
  ): Promise<StaffMember | null> {
    return this.db.$transaction(async (tx) => {
      await this.lockTeam(tx);
      const existing = await tx.staffUser.findUnique({ where: { id } });
      if (!existing) return null;
      const updated = await tx.staffUser.update({ where: { id }, data });
      check(await tx.staffUser.count({ where: { role: "OWNER", active: true } }));
      return updated;
    });
  }

  private lockTeam(tx: Tx): Promise<unknown> {
    return tx.$executeRaw`SELECT pg_advisory_xact_lock(${TEAM_LOCK})`;
  }
}

export const isUniqueViolation = (error: unknown): boolean => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
