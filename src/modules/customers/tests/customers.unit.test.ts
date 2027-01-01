import { describe, expect, it } from "vitest";
import { isOpenGuest } from "../domain/customer.entity";
import { assertRoomForAddress, becomesDefault, defaultAfterRemoval, fallbackName, normalizePhone } from "../domain/customer.rules";
import { TooManyAddressesError } from "../domain/customer.errors";
import { address, customer } from "./customers.fixtures";

describe("normalizePhone", () => {
  it.each([
    ["+229 01 02 03 04 05", "+2290102030405"],
    ["0102030405", "+2290102030405"],
    ["01 02 03 04 05", "+2290102030405"],
    ["97 00 00 00", "+22997000000"],
    ["00229 97 00 00 00", "+22997000000"],
    ["+229-97.00.00.00", "+22997000000"],
    ["+233 24 123 4567", "+233241234567"],
    ["(0229) 97000000", null],
  ])("turns %s into one canonical form", (input, expected) => {
    expect(normalizePhone(input)).toBe(expected);
  });

  it.each(["", "abc", "1234", "+12", "9700000", "97000000000000000000", "+0229", "97 00 00 0x"])("refuses %j", (input) => {
    expect(normalizePhone(input)).toBeNull();
  });

  it("gives the same result however the same number is typed", () => {
    expect(new Set(["+229 97 00 00 00", "00229 97000000", "97000000", "97 00 00 00"].map(normalizePhone)).size).toBe(1);
  });
});

describe("address rules", () => {
  it("stops at ten addresses", () => {
    expect(() => assertRoomForAddress(9)).not.toThrow();
    expect(() => assertRoomForAddress(10)).toThrow(TooManyAddressesError);
  });

  it("makes the first address the default, and any address saved with that wish", () => {
    expect(becomesDefault(0, undefined)).toBe(true);
    expect(becomesDefault(2, undefined)).toBe(false);
    expect(becomesDefault(2, false)).toBe(false);
    expect(becomesDefault(2, true)).toBe(true);
  });

  it("gives the default to the oldest remaining address when the default is removed", () => {
    const removed = address({ id: "00000000-0000-4000-8000-0000000000a9", isDefault: true });
    const older = address({ id: "00000000-0000-4000-8000-0000000000a2", createdAt: new Date("2026-12-02T00:00:00Z") });
    const newer = address({ id: "00000000-0000-4000-8000-0000000000a3", createdAt: new Date("2026-12-05T00:00:00Z") });
    expect(defaultAfterRemoval([newer, older], removed)).toBe(older.id);
    expect(defaultAfterRemoval([newer, older], { ...removed, isDefault: false })).toBeNull();
    expect(defaultAfterRemoval([], removed)).toBeNull();
  });
});

describe("customer helpers", () => {
  it("falls back on the e-mail name when the sign-in gave none", () => {
    expect(fallbackName("  Awa Koffi ", "awa@x.test")).toBe("Awa Koffi");
    expect(fallbackName(undefined, "awa.koffi@x.test")).toBe("awa.koffi");
    expect(fallbackName("   ", "awa@x.test")).toBe("awa");
  });

  it("only treats a profile with no account, not merged and not erased as an open guest", () => {
    expect(isOpenGuest(customer())).toBe(true);
    expect(isOpenGuest(customer({ authUserId: "00000000-0000-4000-8000-000000000001" }))).toBe(false);
    expect(isOpenGuest(customer({ mergedIntoId: "00000000-0000-4000-8000-0000000000c2" }))).toBe(false);
    expect(isOpenGuest(customer({ anonymizedAt: new Date() }))).toBe(false);
  });
});
