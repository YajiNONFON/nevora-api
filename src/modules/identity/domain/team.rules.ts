import { BusinessRuleError } from "@/shared/errors";
import type { Role } from "./permissions";

export interface MemberChange {
  role?: Role;
  active?: boolean;
  name?: string;
}

/** Nobody changes their own role or access: that prevents locking the whole team out by mistake. */
export function assertNotSelfElevation(actorId: string, targetId: string, change: MemberChange): void {
  if (actorId === targetId && (change.role !== undefined || change.active !== undefined)) {
    throw new BusinessRuleError("Vous ne pouvez pas modifier votre propre rôle ou votre accès. Demandez à un autre propriétaire.");
  }
}

/** The shop must always keep at least one active owner. `owners` is the list of active owners after the change. */
export function assertOwnerRemains(activeOwnersAfter: number): void {
  if (activeOwnersAfter < 1) throw new BusinessRuleError("La boutique doit garder au moins un propriétaire actif.");
}

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

/** Name to show for a bootstrap owner when the identity provider gave none: "awa.koffi@x.com" → "Awa Koffi". */
export function nameFromEmail(email: string): string {
  const local = email.split("@")[0] ?? "";
  const words = local.split(/[._-]+/).filter(Boolean);
  if (words.length === 0) return "Propriétaire";
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}
