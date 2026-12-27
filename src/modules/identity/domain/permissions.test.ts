import { describe, expect, it } from "vitest";
import { PERMISSIONS, ROLES, can, permissionsOf } from "./permissions";

describe("permissions", () => {
  it("gives the owner everything", () => {
    expect(permissionsOf("OWNER")).toEqual(PERMISSIONS);
  });

  it("keeps team management for the owner only", () => {
    expect(can("MANAGER", "team:manage")).toBe(false);
    expect(can("PREPARER", "team:manage")).toBe(false);
  });

  it("lets the manager run the shop but not the team", () => {
    for (const permission of ["orders:view", "payments:confirm", "stock:edit", "pricing:edit"] as const) expect(can("MANAGER", permission)).toBe(true);
  });

  it("lets the preparer only see orders", () => {
    expect(permissionsOf("PREPARER")).toEqual(["orders:view"]);
  });

  it("defines every role", () => {
    expect(ROLES).toHaveLength(3);
  });
});
