import { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/shared/db/prisma";
import type { StaffMember } from "./domain/staff.entity";
import type { Role } from "./domain/staff.permissions";

/** Arbitrary constant: the lock that serialises every change to who is on the team. */
const TEAM_LOCK = 4_220_001;

/** Persistence only. Which changes are allowed is decided by the domain rules, in the service. */
export interface TeamTransaction {
  count(): Promise<number>;
  countActiveOwners(): Promise<number>;
  findById(id: string): Promise<StaffMember | null>;
  create(input: { authUserId?: string; email: string; name: string; role: Role; lastLoginAt?: Date }): Promise<StaffMember>;
  update(id: string, data: { name?: string; role?: Role; active?: boolean }): Promise<StaffMember>;
}

export class IdentityRepository {
  constructor(private readonly db: Db) {}

  findByAuthUserId(authUserId: string): Promise<StaffMember | null> {
    return this.db.staffUser.findUnique({ where: { authUserId } });
  }

  findByEmail(email: string): Promise<StaffMember | null> {
    return this.db.staffUser.findUnique({ where: { email } });
  }

  list(): Promise<StaffMember[]> {
    return this.db.staffUser.findMany({ orderBy: [{ createdAt: "asc" }, { email: "asc" }] });
  }

  create(input: { email: string; name: string; role: Role; invitedById: string }): Promise<StaffMember> {
    return this.db.staffUser.create({ data: input });
  }

  /** Binds an invitation to the account that signs in. Returns false when someone bound it first. */
  async linkAuthUser(id: string, authUserId: string, now: Date): Promise<boolean> {
    const { count } = await this.db.staffUser.updateMany({ where: { id, authUserId: null, active: true }, data: { authUserId, lastLoginAt: now } });
    return count === 1;
  }

  async touchLastLogin(id: string, now: Date): Promise<void> {
    await this.db.staffUser.update({ where: { id }, data: { lastLoginAt: now } });
  }

  /**
   * Runs `work` in a database transaction that holds the team lock. Two changes to the team never run at the same time,
   * so a rule such as "at least one owner remains" can be checked safely. Throwing inside `work` rolls everything back.
   */
  inTeamLock<T>(work: (tx: TeamTransaction) => Promise<T>): Promise<T> {
    return this.db.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${TEAM_LOCK})`;
      return work({
        count: () => tx.staffUser.count(),
        countActiveOwners: () => tx.staffUser.count({ where: { role: "OWNER", active: true } }),
        findById: (id) => tx.staffUser.findUnique({ where: { id } }),
        create: (data) => tx.staffUser.create({ data }),
        update: (id, data) => tx.staffUser.update({ where: { id }, data }),
      });
    });
  }
}

export const isUniqueViolation = (error: unknown): boolean => error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
