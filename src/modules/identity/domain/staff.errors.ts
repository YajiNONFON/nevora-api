import { BusinessRuleError, ConflictError, ForbiddenError, NotFoundError } from "@/shared/errors";

export class NotOnTeamError extends ForbiddenError {
  constructor() {
    super("Accès réservé à l’équipe de la boutique.");
  }
}

export class MemberNotFoundError extends NotFoundError {
  constructor() {
    super("Membre introuvable.");
  }
}

export class MemberAlreadyExistsError extends ConflictError {
  constructor() {
    super("Cette adresse e-mail fait déjà partie de l’équipe.");
  }
}

export class SelfChangeError extends BusinessRuleError {
  constructor() {
    super("Vous ne pouvez pas modifier votre propre rôle ou votre accès. Demandez à un autre propriétaire.");
  }
}

export class LastOwnerError extends BusinessRuleError {
  constructor() {
    super("La boutique doit garder au moins un propriétaire actif.");
  }
}
