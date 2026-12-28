import { isPhone } from "@/contract/rules";
import { MOBILE_MONEY_METHODS, type MobileMoneyMethod, type StoreSettings } from "./settings.entity";
import { MobileMoneyAccountMissingError, OnlinePaymentMethodRequiredError, PickupPaymentOptionError } from "./settings.errors";

const hasAccount = (settings: StoreSettings, method: MobileMoneyMethod): boolean => {
  const account = settings.paymentAccounts[method];
  return isPhone(account.number) && account.holder.trim().length >= 2;
};

/** Do the Mobile Money numbers differ between `before` and `after`? Only the owner may do that (money goes to these numbers). */
export function paymentAccountsChanged(before: StoreSettings, after: StoreSettings): boolean {
  return MOBILE_MONEY_METHODS.some(
    (method) => before.paymentAccounts[method].number !== after.paymentAccounts[method].number || before.paymentAccounts[method].holder !== after.paymentAccounts[method].holder,
  );
}

/**
 * Rules that must hold after every change, so that a saved configuration can never contradict itself:
 * - a Mobile Money method can only be on when its account is filled in;
 * - a pickup journey must offer at least one moment to pay;
 * - a journey that takes an online payment needs a Mobile Money method turned on.
 */
export function assertConsistent(settings: StoreSettings): void {
  for (const method of MOBILE_MONEY_METHODS) {
    if (settings.paymentMethods[method] && !hasAccount(settings, method)) throw new MobileMoneyAccountMissingError(method);
  }
  if (settings.checkoutModes.pickup && !settings.pickup.payOnline && !settings.pickup.payAtPickup) throw new PickupPaymentOptionError();
  const takesOnlinePayment = settings.checkoutModes.prepaid || settings.checkoutModes.pay_on_delivery || (settings.checkoutModes.pickup && settings.pickup.payOnline);
  if (takesOnlinePayment && !settings.paymentMethods.mtn_momo && !settings.paymentMethods.moov_money) throw new OnlinePaymentMethodRequiredError();
}

/** What is still missing before customers can order. Not an error: a fresh shop starts like this. */
export function readinessIssues(settings: StoreSettings): string[] {
  const issues: string[] = [];
  if (!Object.values(settings.checkoutModes).some(Boolean)) issues.push("Activez au moins un parcours de commande.");
  if (!isPhone(settings.identity.phone)) issues.push("Ajoutez un numéro de téléphone de contact.");
  return issues;
}
