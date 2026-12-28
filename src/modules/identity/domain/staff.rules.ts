import type { StaffMember } from "./staff.entity";
import { LastOwnerError, SelfChangeError } from "./staff.errors";
import type { Role } from "./staff.permissions";

export interface MemberChange {
  role?: Role;
  active?: boolean;
  name?: string;
}

/** `lastLoginAt` is refreshed at most this often, so a busy dashboard does not write on every request. */
export const LAST_LOGIN_REFRESH_MS = 5 * 60_000;

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/** Nobody changes their own role or access: that prevents locking the whole team out by mistake. */
export function assertNotSelfChange(actorId: string, targetId: string, change: MemberChange): void {
  if (actorId === targetId && (change.role !== undefined || change.active !== undefined)) throw new SelfChangeError();
}

/** The shop must always keep at least one active owner. `activeOwnersAfter` is counted after the change. */
export function assertOwnerRemains(activeOwnersAfter: number): void {
  if (activeOwnersAfter < 1) throw new LastOwnerError();
}

/** An invitation can be accepted once, by an account, while the member is active. */
export const canAcceptInvitation = (member: StaffMember): boolean => member.active && member.authUserId === null;

/** The first owner: only the configured e-mail, only while nobody is on the team yet. */
export function canBootstrapOwner(input: { email: string; bootstrapEmail: string | undefined; teamSize: number }): boolean {
  return input.bootstrapEmail !== undefined && input.teamSize === 0 && normalizeEmail(input.email) === normalizeEmail(input.bootstrapEmail);
}

export function shouldRefreshLastLogin(lastLoginAt: Date | null, now: Date): boolean {
  return lastLoginAt === null || now.getTime() - lastLoginAt.getTime() > LAST_LOGIN_REFRESH_MS;
}

/** Name to show for a bootstrap owner when the identity provider gave none: "awa.koffi@x.com" → "Awa Koffi". */
export function nameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  const words = local.split(/[._-]+/).filter(Boolean);
  if (words.length === 0) return "Propriétaire";
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
