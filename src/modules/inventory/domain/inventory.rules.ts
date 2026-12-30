import { availableOf, type InventoryItem, type ReservationLine } from "./inventory.entity";
import { InsufficientStockError, NegativeStockError, StockBelowReservedError, type Shortage } from "./inventory.errors";

/** One line per variant: the same variant listed twice is added up. */
export function mergeLines(lines: readonly ReservationLine[]): ReservationLine[] {
  const totals = new Map<string, number>();
  for (const line of lines) totals.set(line.variantId, (totals.get(line.variantId) ?? 0) + line.quantity);
  return [...totals].map(([variantId, quantity]) => ({ variantId, quantity }));
}

/** All or nothing: every shortage is reported, and nothing is reserved unless everything is available. */
export function assertEnoughStock(items: ReadonlyMap<string, InventoryItem>, lines: readonly ReservationLine[]): void {
  const shortages: Shortage[] = [];
  for (const line of lines) {
    const available = Math.max(0, items.get(line.variantId) ? availableOf(items.get(line.variantId)!) : 0);
    if (line.quantity > available) shortages.push({ variantId: line.variantId, requested: line.quantity, available });
  }
  if (shortages.length > 0) throw new InsufficientStockError(shortages);
}

/** Invariants that must hold after every change. The database repeats them as CHECK constraints. */
export function assertStockInvariants(next: Pick<InventoryItem, "onHand" | "reserved">): void {
  if (next.onHand < 0) throw new NegativeStockError(next.onHand);
  if (next.reserved < 0) throw new Error("Reserved stock cannot be negative: this is a bug.");
  if (next.reserved > next.onHand) throw new StockBelowReservedError(next.reserved);
}

export type ManualMovement =
  | { type: "entry" | "return"; quantity: number }
  | { type: "loss"; quantity: number }
  | { type: "adjustment"; newQuantity: number };

/** Change of units on hand caused by a manual movement. Entry and return add, loss removes, adjustment sets the counted quantity. */
export function manualDelta(item: Pick<InventoryItem, "onHand">, movement: ManualMovement): number {
  switch (movement.type) {
    case "entry":
    case "return":
      return movement.quantity;
    case "loss":
      return -movement.quantity;
    case "adjustment":
      return movement.newQuantity - item.onHand;
  }
}

/** Applies a manual movement. Refuses to remove units that are not there, or that are promised to an order. */
export function applyManualMovement(item: InventoryItem, movement: ManualMovement): { delta: number; next: { onHand: number; reserved: number } } {
  const delta = manualDelta(item, movement);
  const onHand = item.onHand + delta;
  if (onHand < 0) throw new NegativeStockError(item.onHand);
  if (onHand < item.reserved) throw new StockBelowReservedError(item.reserved);
  return { delta, next: { onHand, reserved: item.reserved } };
}
