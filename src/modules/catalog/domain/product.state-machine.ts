import type { ProductStatus } from "./catalog.entity";
import { InvalidTransitionError } from "./catalog.errors";

/**
 * Life of a product. Only `active` products can be bought.
 * An archived product is kept for history (orders refer to it); it comes back as a draft, never straight on sale.
 */
const transitions: Record<ProductStatus, readonly ProductStatus[]> = {
  draft: ["active", "archived"],
  active: ["draft", "archived"],
  archived: ["draft"],
};

export const canTransition = (from: ProductStatus, to: ProductStatus): boolean => transitions[from].includes(to);

export function assertTransition(from: ProductStatus, to: ProductStatus): void {
  if (!canTransition(from, to)) throw new InvalidTransitionError(from, to);
}

export const nextStatuses = (from: ProductStatus): readonly ProductStatus[] => transitions[from];
