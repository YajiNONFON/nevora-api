import { BusinessRuleError, NotFoundError, ValidationError } from "@/shared/errors";
import { MAX_ADDRESSES } from "./customer.entity";

export class CustomerNotFoundError extends NotFoundError {
  constructor() {
    super("Client introuvable.");
  }
}

export class AddressNotFoundError extends NotFoundError {
  constructor() {
    super("Adresse introuvable.");
  }
}

export class TooManyAddressesError extends BusinessRuleError {
  constructor() {
    super(`Vous pouvez enregistrer jusqu’à ${MAX_ADDRESSES} adresses. Supprimez-en une pour en ajouter une autre.`);
  }
}

export class InvalidPhoneError extends ValidationError {
  constructor(field = "phone") {
    super({ [field]: "Numéro de téléphone invalide." });
  }
}

/** Only a guest profile with no account can be claimed, and never by itself. */
export class GuestNotClaimableError extends BusinessRuleError {
  constructor() {
    super("Ce profil client ne peut pas être rattaché à ce compte.");
  }
}
