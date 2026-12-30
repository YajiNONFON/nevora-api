import type { StoredSettings } from "./domain/settings.entity";
import { readinessIssues } from "./domain/settings.rules";
import type { PublicStoreView, SettingsView } from "./settings.types";

/** Fixed by the product: the shop sells in CFA francs and speaks French (Benin). */
const REGIONAL_FIXED = { currency: "XOF", locale: "fr-BJ" } as const;

/** What the storefront may know. Payment accounts, margin and internal switches are left out on purpose. */
export function toPublicView({ settings }: StoredSettings): PublicStoreView {
  return {
    identity: { ...settings.identity },
    regional: { timezone: settings.regional.timezone, ...REGIONAL_FIXED },
    checkoutModes: { ...settings.checkoutModes },
    stockHoldMinutes: settings.stockHoldMinutes,
    pickup: { ...settings.pickup },
    paymentMethods: { ...settings.paymentMethods },
  };
}

export function toSettingsView(stored: StoredSettings): SettingsView {
  const { settings } = stored;
  return {
    ...toPublicView(stored),
    confirmWithoutFee: settings.confirmWithoutFee,
    paymentAccounts: { mtn_momo: { ...settings.paymentAccounts.mtn_momo }, moov_money: { ...settings.paymentAccounts.moov_money } },
    targetMargin: settings.targetMargin,
    readiness: readinessIssues(settings),
    updatedAt: stored.updatedAt.toISOString(),
    updatedById: stored.updatedById,
  };
}
