import { describe, expect, it } from "vitest";
import { assertXof, maskPhone, safeEqual } from "./safe";

describe("safe helpers", () => {
  it("compares strings without leaking early exits", () => {
    expect(safeEqual("secret", "secret")).toBe(true);
    expect(safeEqual("secret", "secreT")).toBe(false);
    expect(safeEqual("secret", "secret2")).toBe(false);
  });

  it("accepts only whole, non-negative francs", () => {
    expect(assertXof(14500)).toBe(14500);
    expect(assertXof(0)).toBe(0);
    expect(() => assertXof(1.5)).toThrow(RangeError);
    expect(() => assertXof(-1)).toThrow(RangeError);
    expect(() => assertXof(Number.NaN)).toThrow(RangeError);
    expect(() => assertXof(2 ** 60)).toThrow(RangeError);
  });

  it("masks phone numbers for logs", () => {
    expect(maskPhone("+2290197112233")).toBe("+229 ••• 2233");
    expect(maskPhone("123")).toBe("•••");
  });
});
