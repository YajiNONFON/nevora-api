export const MOVEMENT_TYPES = ["entry", "sale", "reservation", "release", "adjustment", "return", "loss"] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** Stock of one variant. `onHand` includes the units that are reserved. */
export interface InventoryItem {
  variantId: string;
  onHand: number;
  reserved: number;
  threshold: number;
}

export type ReservationStatus = "active" | "released" | "expired" | "converted";

export interface Reservation {
  id: string;
  reference: string;
  variantId: string;
  quantity: number;
  status: ReservationStatus;
  expiresAt: Date;
}

export type StockLevel = "out" | "low" | "ok";

/** Units that can still be sold or reserved. */
export const availableOf = (item: Pick<InventoryItem, "onHand" | "reserved">): number => item.onHand - item.reserved;

/** out: nothing left to sell. low: at or under the alert threshold (when one is set). */
export function levelOf(item: InventoryItem): StockLevel {
  const available = availableOf(item);
  if (available <= 0) return "out";
  return item.threshold > 0 && available <= item.threshold ? "low" : "ok";
}

export interface ReservationLine {
  variantId: string;
  quantity: number;
}
