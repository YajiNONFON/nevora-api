import { timingSafeEqual } from "node:crypto";

/** Constant-time string comparison, for tokens and webhook signatures. */
export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) {
    // Still spend the same time on a comparison so the length is not the only thing that differs.
    timingSafeEqual(left, left);
    return false;
  }
  return timingSafeEqual(left, right);
}

/** Money is an integer number of francs (XOF has no decimals). Refuses floats, negatives and unsafe numbers. */
export function assertXof(amount: number, label = "montant"): number {
  if (!Number.isSafeInteger(amount) || amount < 0) throw new RangeError(`Le ${label} doit être un entier positif de francs CFA.`);
  return amount;
}

/** "+2290197112233" → "+229 ••• 2233", for logs and support screens. */
export function maskPhone(phone: string): string {
  const digits = phone.replace(/\D/g, "");
  if (digits.length < 8) return "•••";
  return `+${digits.slice(0, 3)} ••• ${digits.slice(-4)}`;
}
