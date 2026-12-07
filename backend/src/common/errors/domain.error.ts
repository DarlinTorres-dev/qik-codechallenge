/**
 * Base class for business-rule violations raised by the domain and application layers.
 * They know nothing about HTTP or GraphQL: `DomainExceptionFilter` translates the `code`
 * into the right response for each transport.
 */
export abstract class DomainError extends Error {
  abstract readonly code: string;

  constructor(message: string) {
    super(message);
    this.name = new.target.name;
  }
}
