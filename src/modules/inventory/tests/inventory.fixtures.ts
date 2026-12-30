import type { InventoryItem } from "../domain/inventory.entity";

export const VARIANT_A = "00000000-0000-4000-8000-0000000000a1";
export const VARIANT_B = "00000000-0000-4000-8000-0000000000b1";

export const item = (overrides: Partial<InventoryItem> = {}): InventoryItem => ({ variantId: VARIANT_A, onHand: 10, reserved: 0, threshold: 0, ...overrides });

export const itemsOf = (...list: InventoryItem[]): Map<string, InventoryItem> => new Map(list.map((entry) => [entry.variantId, entry]));
