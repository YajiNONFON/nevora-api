import type { CheckoutMode, PaymentMethod } from "@/contract/types";

export type MobileMoneyMethod = "mtn_momo" | "moov_money";
export const MOBILE_MONEY_METHODS: readonly MobileMoneyMethod[] = ["mtn_momo", "moov_money"];

export interface MobileMoneyAccount {
  number: string;
  holder: string;
}

/**
 * The configuration of the shop. Field names follow the shared contract (`ShopSettings`) where they exist there;
 * zones, pickup points and couriers are M09's and are not part of it.
 */
export interface StoreSettings {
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
  regional: { timezone: string };
  checkoutModes: Record<CheckoutMode, boolean>;
  pickup: { reservationHours: number; payOnline: boolean; payAtPickup: boolean; depositPercent: number };
  confirmWithoutFee: boolean;
  /** How long stock stays reserved for an order that is not paid yet, in minutes (10 to 120). */
  stockHoldMinutes: number;
  paymentMethods: Record<PaymentMethod, boolean>;
  paymentAccounts: Record<MobileMoneyMethod, MobileMoneyAccount>;
  targetMargin: number;
}

/** A stored configuration: the settings plus who changed them last and when. */
export interface StoredSettings {
  settings: StoreSettings;
  updatedAt: Date;
  updatedById: string | null;
}

/** A change request: every field is optional, and nested objects may be partial. */
export interface SettingsPatch {
  identity?: Partial<StoreSettings["identity"]>;
  regional?: Partial<StoreSettings["regional"]>;
  checkoutModes?: Partial<StoreSettings["checkoutModes"]>;
  pickup?: Partial<StoreSettings["pickup"]>;
  confirmWithoutFee?: boolean;
  stockHoldMinutes?: number;
  paymentMethods?: Partial<StoreSettings["paymentMethods"]>;
  paymentAccounts?: { [K in MobileMoneyMethod]?: Partial<MobileMoneyAccount> };
  targetMargin?: number;
}

/** Merges a change request into the current settings. Pure: returns a new object. */
export function applyPatch(current: StoreSettings, patch: SettingsPatch): StoreSettings {
  return {
    identity: { ...current.identity, ...patch.identity },
    regional: { ...current.regional, ...patch.regional },
    checkoutModes: { ...current.checkoutModes, ...patch.checkoutModes },
    pickup: { ...current.pickup, ...patch.pickup },
    confirmWithoutFee: patch.confirmWithoutFee ?? current.confirmWithoutFee,
    stockHoldMinutes: patch.stockHoldMinutes ?? current.stockHoldMinutes,
    paymentMethods: { ...current.paymentMethods, ...patch.paymentMethods },
    paymentAccounts: {
      mtn_momo: { ...current.paymentAccounts.mtn_momo, ...patch.paymentAccounts?.mtn_momo },
      moov_money: { ...current.paymentAccounts.moov_money, ...patch.paymentAccounts?.moov_money },
    },
    targetMargin: patch.targetMargin ?? current.targetMargin,
  };
}
