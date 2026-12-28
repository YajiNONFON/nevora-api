import { BusinessRuleError, ForbiddenError } from "@/shared/errors";
import { paymentMethodLabels } from "@/contract/types";
import type { MobileMoneyMethod } from "./settings.entity";

export class MobileMoneyAccountMissingError extends BusinessRuleError {
  constructor(method: MobileMoneyMethod) {
    super(`Renseignez le numéro et le titulaire ${paymentMethodLabels[method]} avant d’activer ce moyen de paiement.`);
  }
}

export class PickupPaymentOptionError extends BusinessRuleError {
  constructor() {
    super("Le retrait en boutique doit proposer au moins un moment de paiement : maintenant ou au retrait.");
  }
}

export class OnlinePaymentMethodRequiredError extends BusinessRuleError {
  constructor() {
    super("Activez MTN MoMo ou Moov Money : les parcours choisis demandent un paiement par Mobile Money.");
  }
}

export class PaymentAccountsForbiddenError extends ForbiddenError {
  constructor() {
    super("Seul le propriétaire peut modifier les numéros Mobile Money de réception.");
  }
}
