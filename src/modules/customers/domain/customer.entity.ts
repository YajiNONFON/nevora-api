export const MAX_ADDRESSES = 10;

export interface Customer {
  id: string;
  authUserId: string | null;
  email: string | null;
  phone: string | null;
  fullName: string;
  mergedIntoId: string | null;
  anonymizedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CustomerAddress {
  id: string;
  customerId: string;
  label: string;
  recipientName: string;
  phone: string;
  city: string;
  neighborhood: string;
  details: string;
  landmark: string;
  isDefault: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AddressFields {
  label: string;
  recipientName: string;
  phone: string;
  city: string;
  neighborhood: string;
  details: string;
  landmark: string;
}

export const ERASED_NAME = "Client supprimé";

/** A guest is known from an order only: no account, not merged, not erased. */
export const isOpenGuest = (customer: Customer): boolean => customer.authUserId === null && customer.mergedIntoId === null && customer.anonymizedAt === null;
