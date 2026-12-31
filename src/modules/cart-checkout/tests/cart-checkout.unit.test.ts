import { describe, expect, it } from "vitest";
import { priceCart, mergeLines } from "../domain/cart.rules";
import { catalogueOf, sellable, V1, V2 } from "./cart-checkout.fixtures";

describe("mergeLines", () => {
  it("adds up the same variant and keeps the first-seen order", () => {
    const merged = mergeLines([
      { variantId: V1, quantity: 1 },
      { variantId: V2, quantity: 2 },
      { variantId: V1, quantity: 3 },
    ]);
    expect(merged).toEqual([
      { variantId: V1, quantity: 4 },
      { variantId: V2, quantity: 2 },
    ]);
  });
});

describe("priceCart", () => {
  const catalogue = catalogueOf(sellable(), sellable({ variantId: V2, unitPrice: 12_000 }));

  it("prices every line from the catalogue and totals them", () => {
    const cart = priceCart([{ variantId: V1, quantity: 2 }, { variantId: V2, quantity: 1 }], catalogue, new Map([[V1, 10], [V2, 5]]));
    expect(cart.orderable).toBe(true);
    expect(cart.lines.map((line) => line.lineTotal)).toEqual([10_000, 12_000]);
    expect(cart.totals).toEqual({ itemCount: 3, subtotal: 22_000, total: 22_000 });
  });

  it("ignores the price the browser sends but reports when it differs", () => {
    const cart = priceCart([{ variantId: V1, quantity: 1, expectedUnitPrice: 4_000 }], catalogue, new Map([[V1, 3]]));
    expect(cart.lines[0]!.lineTotal).toBe(5_000);
    expect(cart.lines[0]!.issues).toEqual([{ code: "price_changed", message: expect.any(String), unitPrice: 5_000 }]);
    expect(cart.orderable).toBe(false);
  });

  it("accepts a price that matches", () => {
    expect(priceCart([{ variantId: V1, quantity: 1, expectedUnitPrice: 5_000 }], catalogue, new Map([[V1, 3]])).orderable).toBe(true);
  });

  it("flags a variant that cannot be bought and leaves it out of the totals", () => {
    const cart = priceCart([{ variantId: V2, quantity: 2 }], catalogueOf(sellable()), new Map());
    expect(cart.lines[0]).toMatchObject({ item: null, lineTotal: 0, issues: [{ code: "unavailable" }] });
    expect(cart.totals).toEqual({ itemCount: 0, subtotal: 0, total: 0 });
    expect(cart.orderable).toBe(false);
  });

  it("distinguishes out of stock from not enough stock", () => {
    const out = priceCart([{ variantId: V1, quantity: 1 }], catalogue, new Map([[V1, 0]]));
    expect(out.lines[0]!.issues[0]).toMatchObject({ code: "out_of_stock", available: 0 });
    const short = priceCart([{ variantId: V1, quantity: 5 }], catalogue, new Map([[V1, 2]]));
    expect(short.lines[0]!.issues[0]).toMatchObject({ code: "not_enough_stock", available: 2 });
  });

  it("counts duplicated lines together against the stock", () => {
    const cart = priceCart([{ variantId: V1, quantity: 2 }, { variantId: V1, quantity: 2 }], catalogue, new Map([[V1, 3]]));
    expect(cart.lines).toHaveLength(1);
    expect(cart.lines[0]!.issues[0]).toMatchObject({ code: "not_enough_stock", available: 3 });
  });

  it("refuses more than 100 units of one article", () => {
    const cart = priceCart([{ variantId: V1, quantity: 101 }], catalogue, new Map([[V1, 500]]));
    expect(cart.lines[0]!.issues.map((issue) => issue.code)).toContain("max_quantity");
  });
});
