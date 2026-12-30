import type { StoreSettings } from "../domain/settings.entity";

/** A complete, valid configuration that takes orders through every journey. Tests change what they need. */
export const readySettings = (): StoreSettings => ({
  identity: {
    name: "NÉVORA",
    tagline: "Cosmétiques",
    description: "",
    email: "contact@nevora.test",
    phone: "+22997000001",
    whatsapp: null,
    address: "Cotonou",
    logoUrl: null,
    primaryColor: "#2557d6",
    domain: null,
  },
  regional: { timezone: "Africa/Porto-Novo" },
  checkoutModes: { prepaid: true, pickup: true, pay_on_delivery: true },
  pickup: { reservationHours: 48, payOnline: true, payAtPickup: true, depositPercent: 30 },
  confirmWithoutFee: false,
  stockHoldMinutes: 30,
  paymentMethods: { mtn_momo: true, moov_money: true, cash: true },
  paymentAccounts: { mtn_momo: { number: "+22997000001", holder: "Awa Test" }, moov_money: { number: "+22996000002", holder: "Awa Test" } },
  targetMargin: 40,
});

/** The same configuration with every journey and method off, as a fresh shop starts. */
export const freshSettings = (): StoreSettings => ({
  ...readySettings(),
  checkoutModes: { prepaid: false, pickup: false, pay_on_delivery: false },
  paymentMethods: { mtn_momo: false, moov_money: false, cash: false },
  paymentAccounts: { mtn_momo: { number: "", holder: "" }, moov_money: { number: "", holder: "" } },
  identity: { ...readySettings().identity, phone: "", email: "", tagline: "", address: "" },
});
