import { BusinessRuleError, ConflictError, NotFoundError } from "@/shared/errors";
import type { ReservationStatus } from "./inventory.entity";

export interface Shortage {
  variantId: string;
  requested: number;
  available: number;
}

export class InsufficientStockError extends BusinessRuleError {
  constructor(public readonly shortages: Shortage[]) {
    super("Stock insuffisant pour au moins un article.", { shortages });
  }
}

export class StockBelowReservedError extends BusinessRuleError {
  constructor(reserved: number) {
    super(`Impossible : ${reserved} unité(s) sont réservées pour des commandes en cours. Le stock ne peut pas descendre en dessous.`, { reserved });
  }
}

export class NegativeStockError extends BusinessRuleError {
  constructor(onHand: number) {
    super(`Impossible : il n’y a que ${onHand} unité(s) en stock.`, { onHand });
  }
}

export class StockVariantNotFoundError extends NotFoundError {
  constructor() {
    super("Variante introuvable.");
  }
}

export class ReservationNotFoundError extends NotFoundError {
  constructor() {
    super("Réservation introuvable.");
  }
}

export class ReservationNotActiveError extends BusinessRuleError {
  constructor(status: ReservationStatus) {
    super(`Cette réservation n’est plus active (${status}).`, { status });
  }
}

export class ReferenceAlreadyReservedError extends ConflictError {
  constructor() {
    super("Du stock est déjà réservé pour cette référence.");
  }
}

export class ReservationDeadlineError extends BusinessRuleError {
  constructor() {
    super("L’échéance d’une réservation doit être dans le futur.");
  }
}

export class JobsNotConfiguredError extends BusinessRuleError {
  constructor() {
    super("Les tâches planifiées ne sont pas configurées (CRON_SECRET).");
  }
}
