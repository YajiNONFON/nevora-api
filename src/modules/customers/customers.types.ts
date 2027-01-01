import type { Logger } from "pino";
import type { IdentityModule } from "@/modules/identity/identity.module";
import type { Db } from "@/shared/db/prisma";

export interface CustomersDeps {
  db: Db;
  identity: Pick<IdentityModule, "authenticate" | "requireStaff">;
  logger: Logger;
  /** Clock, replaceable in tests. */
  now?: () => Date;
}

export interface AddressView {
  id: string;
  label: string;
  recipientName: string;
  phone: string;
  city: string;
  neighborhood: string;
  details: string;
  landmark: string;
  isDefault: boolean;
}

/** What a customer sees of their own account. */
export interface AccountView {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  addresses: AddressView[];
  createdAt: string;
}

/** What the team sees. Never the sign-in identifier. */
export interface CustomerSummaryView {
  id: string;
  fullName: string;
  email: string | null;
  phone: string | null;
  hasAccount: boolean;
  createdAt: string;
}

export interface CustomerDetailView extends CustomerSummaryView {
  addresses: AddressView[];
}

/** What orders (M07) need from a guest checkout. */
export interface GuestContact {
  fullName: string;
  phone: string;
  email?: string | null;
}
