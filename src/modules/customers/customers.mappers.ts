import type { Customer, CustomerAddress } from "./domain/customer.entity";
import type { AccountView, AddressView, CustomerDetailView, CustomerSummaryView } from "./customers.types";

export const toAddressView = (address: CustomerAddress): AddressView => ({
  id: address.id,
  label: address.label,
  recipientName: address.recipientName,
  phone: address.phone,
  city: address.city,
  neighborhood: address.neighborhood,
  details: address.details,
  landmark: address.landmark,
  isDefault: address.isDefault,
});

/** Default address first, then the oldest. */
const ordered = (addresses: readonly CustomerAddress[]): AddressView[] =>
  [...addresses].sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id)).map(toAddressView);

export const toAccountView = (customer: Customer, addresses: readonly CustomerAddress[]): AccountView => ({
  id: customer.id,
  fullName: customer.fullName,
  email: customer.email,
  phone: customer.phone,
  addresses: ordered(addresses),
  createdAt: customer.createdAt.toISOString(),
});

export const toSummaryView = (customer: Customer): CustomerSummaryView => ({
  id: customer.id,
  fullName: customer.fullName,
  email: customer.email,
  phone: customer.phone,
  hasAccount: customer.authUserId !== null,
  createdAt: customer.createdAt.toISOString(),
});

export const toDetailView = (customer: Customer, addresses: readonly CustomerAddress[]): CustomerDetailView => ({ ...toSummaryView(customer), addresses: ordered(addresses) });
