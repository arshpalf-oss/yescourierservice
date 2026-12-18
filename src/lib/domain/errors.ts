export class DomainError extends Error {
  constructor(
    message: string,
    public readonly status = 400,
    public readonly code = "DOMAIN_ERROR",
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = "DomainError";
  }
}

export class ValidationError extends DomainError {
  constructor(message: string, details?: unknown) {
    super(message, 422, "VALIDATION_ERROR", details);
  }
}

export class UnauthorizedError extends DomainError {
  constructor(message = "Please sign in to continue") {
    super(message, 401, "UNAUTHORIZED");
  }
}

export class ForbiddenError extends DomainError {
  constructor(message = "You do not have permission to perform this action") {
    super(message, 403, "FORBIDDEN");
  }
}

export class NotFoundError extends DomainError {
  constructor(entity = "Record") {
    super(`${entity} not found`, 404, "NOT_FOUND");
  }
}

export class ConflictError extends DomainError {
  constructor(message: string, details?: unknown) {
    super(message, 409, "CONFLICT", details);
  }
}

export class IdempotencyConflictError extends DomainError {
  constructor(message: string) {
    super(message, 409, "IDEMPOTENCY_CONFLICT");
  }
}

export class RateLimitError extends DomainError {
  constructor(retryAfter = 60) {
    super("Too many requests. Please try again shortly.", 429, "RATE_LIMITED", { retryAfter });
  }
}
