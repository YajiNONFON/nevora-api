/**
 * Every failure the API reports on purpose is an AppError: a stable machine code, an HTTP status and a message
 * that is safe to show to the client. Anything else is a bug and is reported as a generic 500.
 */
export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "BUSINESS_RULE"
  | "PAYLOAD_TOO_LARGE"
  | "RATE_LIMITED"
  | "INTERNAL_ERROR";

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class ValidationError extends AppError {
  /** `fields` maps a field path (e.g. "lines.0.quantity") to a French message. */
  constructor(fields: Record<string, string>, message = "Certaines informations sont invalides.") {
    super("VALIDATION_ERROR", 400, message, { fields });
  }
}

export class UnauthenticatedError extends AppError {
  constructor(message = "Connexion requise.") {
    super("UNAUTHENTICATED", 401, message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Vous n’avez pas le droit d’effectuer cette action.") {
    super("FORBIDDEN", 403, message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Ressource introuvable.") {
    super("NOT_FOUND", 404, message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super("CONFLICT", 409, message, details);
  }
}

/** The request is well formed but breaks a business rule (stock, state machine, minimum amount…). */
export class BusinessRuleError extends AppError {
  constructor(message: string, details?: unknown) {
    super("BUSINESS_RULE", 422, message, details);
  }
}
