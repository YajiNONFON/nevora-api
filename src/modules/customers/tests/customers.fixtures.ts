import type { Customer, CustomerAddress } from "../domain/customer.entity";

const at = (iso: string) => new Date(iso);

export const address = (overrides: Partial<CustomerAddress> = {}): CustomerAddress => ({
  id: "00000000-0000-4000-8000-0000000000a1",
  customerId: "00000000-0000-4000-8000-0000000000c1",
  label: "Maison",
  recipientName: "Awa Koffi",
  phone: "+22901020304",
  city: "Cotonou",
  neighborhood: "Fidjrossè",
  details: "Rue 123, maison bleue",
  landmark: "Face à la pharmacie",
  isDefault: false,
  createdAt: at("2026-12-01T10:00:00Z"),
  updatedAt: at("2026-12-01T10:00:00Z"),
  ...overrides,
});

export const customer = (overrides: Partial<Customer> = {}): Customer => ({
  id: "00000000-0000-4000-8000-0000000000c1",
  authUserId: null,
  email: null,
  phone: "+22901020304",
  fullName: "Awa Koffi",
  mergedIntoId: null,
  anonymizedAt: null,
  createdAt: at("2026-12-01T10:00:00Z"),
  updatedAt: at("2026-12-01T10:00:00Z"),
  ...overrides,
});

/** The body of a valid address, as the storefront form sends it. */
export const addressBody = (overrides: Record<string, unknown> = {}) => ({
  label: "Maison",
  recipientName: "Awa Koffi",
  phone: "01 02 03 04 05",
  city: "Cotonou",
  neighborhood: "Fidjrossè",
  details: "Rue 123, maison bleue",
  landmark: "Face à la pharmacie",
  ...overrides,
});
