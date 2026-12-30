import type { Logger } from "pino";
import type { IdentityModule } from "@/modules/identity/identity.module";
import type { Db } from "@/shared/db/prisma";

/** Contact and branding the storefront shows to everyone. */
export interface PublicStoreView {
  identity: {
    name: string;
    tagline: string;
    description: string;
    email: string;
    phone: string;
    whatsapp: string | null;
    address: string;
    logoUrl: string | null;
    primaryColor: string;
    domain: string | null;
  };
  regional: { timezone: string; currency: "XOF"; locale: "fr-BJ" };
  checkoutModes: { prepaid: boolean; pickup: boolean; pay_on_delivery: boolean };
  /** Minutes an unpaid order keeps its stock reserved. */
  stockHoldMinutes: number;
  pickup: { reservationHours: number; payOnline: boolean; payAtPickup: boolean; depositPercent: number };
  paymentMethods: { mtn_momo: boolean; moov_money: boolean; cash: boolean };
}

/** Everything, for the team: the public view plus internal settings, readiness and last change. */
export interface SettingsView extends PublicStoreView {
  confirmWithoutFee: boolean;
  paymentAccounts: { mtn_momo: { number: string; holder: string }; moov_money: { number: string; holder: string } };
  targetMargin: number;
  /** Empty when customers can order. */
  readiness: string[];
  updatedAt: string;
  updatedById: string | null;
}

export interface StoreSettingsDeps {
  db: Db;
  identity: Pick<IdentityModule, "authenticate" | "requireStaff">;
  logger: Logger;
}
