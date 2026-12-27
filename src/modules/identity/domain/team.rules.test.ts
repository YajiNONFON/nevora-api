import { describe, expect, it } from "vitest";
import { BusinessRuleError } from "@/shared/errors";
import { assertNotSelfElevation, assertOwnerRemains, nameFromEmail, normalizeEmail } from "./team.rules";

describe("team rules", () => {
  it("forbids changing your own role or access, but not your name", () => {
    expect(() => assertNotSelfElevation("a", "a", { role: "MANAGER" })).toThrow(BusinessRuleError);
    expect(() => assertNotSelfElevation("a", "a", { active: false })).toThrow(BusinessRuleError);
    expect(() => assertNotSelfElevation("a", "a", { name: "Awa" })).not.toThrow();
    expect(() => assertNotSelfElevation("a", "b", { role: "MANAGER" })).not.toThrow();
  });

  it("keeps at least one active owner", () => {
    expect(() => assertOwnerRemains(0)).toThrow(BusinessRuleError);
    expect(() => assertOwnerRemains(1)).not.toThrow();
  });

  it("normalises e-mails and builds a display name", () => {
    expect(normalizeEmail("  Awa.Koffi@Example.COM ")).toBe("awa.koffi@example.com");
    expect(nameFromEmail("awa.koffi@example.com")).toBe("Awa Koffi");
    expect(nameFromEmail("@example.com")).toBe("Propriétaire");
  });
});
