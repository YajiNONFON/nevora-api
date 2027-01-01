import { TooManyAddressesError } from "./customer.errors";
import { MAX_ADDRESSES, type Customer, type CustomerAddress } from "./customer.entity";

/**
 * One canonical form for a phone number, so the same person is recognised however they type it.
 * `+229 01 02 03 04 05`, `0022901020304`, `01 02 03 04 05` and `0102030405` all give `+22901020304…`.
 * A number with 8 or 10 digits and no country code is taken as Beninese. Anything else needs its own `+` or `00`.
 */
export function normalizePhone(input: string): string | null {
  const trimmed = input.trim();
  if (!/^[+\d][\d\s.\-()]*$/.test(trimmed)) return null;
  const digits = trimmed.replace(/\D/g, "");
  let international: string;
  if (trimmed.startsWith("+")) international = digits;
  else if (digits.startsWith("00")) international = digits.slice(2);
  else if (digits.length === 8 || digits.length === 10) international = `229${digits}`;
  else return null;
  return international.length >= 8 && international.length <= 15 && !international.startsWith("0") ? `+${international}` : null;
}

export function assertRoomForAddress(currentCount: number): void {
  if (currentCount >= MAX_ADDRESSES) throw new TooManyAddressesError();
}

/** The first address is the default; so is any address saved with that wish. */
export const becomesDefault = (currentCount: number, wanted: boolean | undefined): boolean => currentCount === 0 || wanted === true;

/** When the default address is deleted, the oldest remaining one takes over. */
export function defaultAfterRemoval(remaining: readonly CustomerAddress[], removed: CustomerAddress): string | null {
  if (!removed.isDefault || remaining.length === 0) return null;
  return [...remaining].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))[0]!.id;
}

/** A name for an account created from a sign-in that gave none: the part of the e-mail before the @. */
export const fallbackName = (name: string | undefined, email: string): string => (name?.trim() ? name.trim() : (email.split("@")[0] || "Client"));

export const isErased = (customer: Customer): boolean => customer.anonymizedAt !== null;
