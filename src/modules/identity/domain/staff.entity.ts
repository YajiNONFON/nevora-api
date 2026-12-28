import type { Role } from "./staff.permissions";

/** A member of the shop team, as the domain sees it. Customers are not team members (M06). */
export interface StaffMember {
  id: string;
  /** Supabase Auth user id. Null until the invited person signs in for the first time. */
  authUserId: string | null;
  /** Lower-cased. */
  email: string;
  name: string;
  role: Role;
  active: boolean;
  invitedById: string | null;
  lastLoginAt: Date | null;
  createdAt: Date;
}

export const hasJoined = (member: StaffMember): boolean => member.authUserId !== null;

/** The invitation becomes bound to the account that accepted it. */
export const linkToAccount = (member: StaffMember, authUserId: string, now: Date): StaffMember => ({ ...member, authUserId, lastLoginAt: now });

export const recordLogin = (member: StaffMember, now: Date): StaffMember => ({ ...member, lastLoginAt: now });
