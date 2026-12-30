import { describe, expect, it } from "vitest";
import { availableOf, levelOf } from "../domain/inventory.entity";
import { InsufficientStockError, NegativeStockError, ReservationNotActiveError, StockBelowReservedError } from "../domain/inventory.errors";
import { applyManualMovement, assertEnoughStock, assertStockInvariants, mergeLines } from "../domain/inventory.rules";
import { assertTransition, canTransition } from "../domain/reservation.state-machine";
import { availabilityQuery, movementBody, stockListQuery, thresholdBody } from "../inventory.dto";
import { VARIANT_A, VARIANT_B, item, itemsOf } from "./inventory.fixtures";

describe("stock levels", () => {
  it("counts what can still be sold", () => {
    expect(availableOf(item({ onHand: 10, reserved: 4 }))).toBe(6);
  });

  it("says out, low or ok", () => {
    expect(levelOf(item({ onHand: 0 }))).toBe("out");
    expect(levelOf(item({ onHand: 5, reserved: 5 }))).toBe("out");
    expect(levelOf(item({ onHand: 5, threshold: 5 }))).toBe("low");
    expect(levelOf(item({ onHand: 6, reserved: 1, threshold: 5 }))).toBe("low");
    expect(levelOf(item({ onHand: 6, threshold: 5 }))).toBe("ok");
    expect(levelOf(item({ onHand: 1, threshold: 0 }))).toBe("ok"); // no threshold, no alert
  });
});

describe("reservation lines", () => {
  it("adds up the same variant listed twice", () => {
    expect(mergeLines([{ variantId: VARIANT_A, quantity: 1 }, { variantId: VARIANT_B, quantity: 2 }, { variantId: VARIANT_A, quantity: 3 }])).toEqual([
      { variantId: VARIANT_A, quantity: 4 },
      { variantId: VARIANT_B, quantity: 2 },
    ]);
  });

  it("is all or nothing, and reports every shortage", () => {
    const items = itemsOf(item({ onHand: 5, reserved: 2 }), item({ variantId: VARIANT_B, onHand: 1 }));
    expect(() => assertEnoughStock(items, [{ variantId: VARIANT_A, quantity: 3 }, { variantId: VARIANT_B, quantity: 1 }])).not.toThrow();
    try {
      assertEnoughStock(items, [{ variantId: VARIANT_A, quantity: 4 }, { variantId: VARIANT_B, quantity: 2 }]);
      expect.unreachable();
    } catch (error) {
      expect(error).toBeInstanceOf(InsufficientStockError);
      expect((error as InsufficientStockError).shortages).toEqual([
        { variantId: VARIANT_A, requested: 4, available: 3 },
        { variantId: VARIANT_B, requested: 2, available: 1 },
      ]);
    }
  });

  it("treats a variant with no stock row as having none", () => {
    expect(() => assertEnoughStock(new Map(), [{ variantId: VARIANT_A, quantity: 1 }])).toThrow(InsufficientStockError);
  });
});

describe("manual movements", () => {
  it("adds on entry and return, removes on loss, sets the counted quantity on adjustment", () => {
    const stock = item({ onHand: 10, reserved: 3 });
    expect(applyManualMovement(stock, { type: "entry", quantity: 5 })).toEqual({ delta: 5, next: { onHand: 15, reserved: 3 } });
    expect(applyManualMovement(stock, { type: "return", quantity: 1 })).toEqual({ delta: 1, next: { onHand: 11, reserved: 3 } });
    expect(applyManualMovement(stock, { type: "loss", quantity: 2 })).toEqual({ delta: -2, next: { onHand: 8, reserved: 3 } });
    expect(applyManualMovement(stock, { type: "adjustment", newQuantity: 7 })).toEqual({ delta: -3, next: { onHand: 7, reserved: 3 } });
    expect(applyManualMovement(stock, { type: "adjustment", newQuantity: 12 })).toEqual({ delta: 2, next: { onHand: 12, reserved: 3 } });
  });

  it("never goes below zero, nor below what is promised to orders", () => {
    expect(() => applyManualMovement(item({ onHand: 2 }), { type: "loss", quantity: 3 })).toThrow(NegativeStockError);
    expect(() => applyManualMovement(item({ onHand: 10, reserved: 6 }), { type: "loss", quantity: 5 })).toThrow(StockBelowReservedError);
    expect(() => applyManualMovement(item({ onHand: 10, reserved: 6 }), { type: "adjustment", newQuantity: 5 })).toThrow(StockBelowReservedError);
    expect(() => applyManualMovement(item({ onHand: 10, reserved: 6 }), { type: "loss", quantity: 4 })).not.toThrow();
  });

  it("checks the invariants after any change", () => {
    expect(() => assertStockInvariants({ onHand: 5, reserved: 5 })).not.toThrow();
    expect(() => assertStockInvariants({ onHand: 5, reserved: 6 })).toThrow(StockBelowReservedError);
    expect(() => assertStockInvariants({ onHand: -1, reserved: 0 })).toThrow(NegativeStockError);
  });
});

describe("reservation state machine", () => {
  it("settles an active reservation once, and nothing moves afterwards", () => {
    for (const to of ["released", "expired", "converted"] as const) expect(canTransition("active", to)).toBe(true);
    for (const from of ["released", "expired", "converted"] as const) {
      for (const to of ["active", "released", "expired", "converted"] as const) expect(canTransition(from, to), `${from} → ${to}`).toBe(false);
    }
    expect(() => assertTransition("converted", "released")).toThrow(ReservationNotActiveError);
  });
});

describe("input schemas", () => {
  it("accepts the four manual movements and nothing else", () => {
    expect(movementBody.safeParse({ type: "entry", quantity: 5 }).data).toEqual({ type: "entry", quantity: 5, reason: "" });
    expect(movementBody.safeParse({ type: "return", quantity: 1, reason: "Client" }).success).toBe(true);
    expect(movementBody.safeParse({ type: "loss", quantity: 1, reason: "Cassé" }).success).toBe(true);
    expect(movementBody.safeParse({ type: "adjustment", newQuantity: 0, reason: "Inventaire" }).success).toBe(true);
    for (const type of ["sale", "reservation", "release"]) expect(movementBody.safeParse({ type, quantity: 1, reason: "abc" }).success, type).toBe(false);
  });

  it("refuses non-integer or non-positive quantities, a loss without a reason and unknown fields", () => {
    expect(movementBody.safeParse({ type: "entry", quantity: 0 }).success).toBe(false);
    expect(movementBody.safeParse({ type: "entry", quantity: 1.5 }).success).toBe(false);
    expect(movementBody.safeParse({ type: "entry", quantity: -2 }).success).toBe(false);
    expect(movementBody.safeParse({ type: "loss", quantity: 1 }).success).toBe(false);
    expect(movementBody.safeParse({ type: "loss", quantity: 1, reason: "ab" }).success).toBe(false);
    expect(movementBody.safeParse({ type: "adjustment", newQuantity: -1, reason: "abc" }).success).toBe(false);
    expect(movementBody.safeParse({ type: "entry", quantity: 1, delta: 5 }).success).toBe(false);
    expect(thresholdBody.safeParse({ threshold: -1 }).success).toBe(false);
    expect(thresholdBody.safeParse({ threshold: 5 }).success).toBe(true);
  });

  it("parses the list and availability queries", () => {
    expect(stockListQuery.parse({ alert: "true" }).alert).toBe(true);
    expect(stockListQuery.safeParse({ alert: "maybe" }).success).toBe(false);
    expect(availabilityQuery.parse({ variantIds: `${VARIANT_A}, ${VARIANT_B}` }).variantIds).toEqual([VARIANT_A, VARIANT_B]);
    expect(availabilityQuery.safeParse({ variantIds: "nope" }).success).toBe(false);
    expect(availabilityQuery.safeParse({ variantIds: "" }).success).toBe(false);
    const many = Array.from({ length: 51 }, (_, n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`).join(",");
    expect(availabilityQuery.safeParse({ variantIds: many }).success).toBe(false);
  });
});
