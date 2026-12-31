import { ValidationError } from "@/shared/errors";

/**
 * Anti-bot trap for public forms. The field has a neutral name and is hidden from people; a human never fills it,
 * a script that fills every field does. A filled trap is refused before any business work, with a message that
 * does not reveal why.
 */
export const HONEYPOT_FIELD = "company";

export function rejectIfHoneypotFilled(value: unknown): void {
  if (typeof value === "string" && value.trim() !== "") throw new ValidationError({}, "Requête invalide.");
}
