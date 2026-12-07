import { DomainError } from '../../../common/errors/domain.error';

/**
 * Raised both for an account that does not exist AND for one that belongs to someone else:
 * the caller must not be able to tell the two apart, or ids could be probed.
 */
export class AccountNotFoundError extends DomainError {
  readonly code = 'NOT_FOUND';

  constructor() {
    super('Account not found');
  }
}

/**
 * Internal signal between the repository and the create use case: the randomly generated
 * number collided with an existing one. NOT a DomainError on purpose: it must never reach
 * a client (the use case retries with a new number).
 */
export class AccountNumberTakenError extends Error {
  constructor() {
    super('Account number already exists');
    this.name = 'AccountNumberTakenError';
  }
}
