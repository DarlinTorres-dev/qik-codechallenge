import { DomainError } from '../../../common/errors/domain.error';

export class InsufficientFundsError extends DomainError {
  readonly code = 'INSUFFICIENT_FUNDS';

  constructor() {
    super('Insufficient funds');
  }
}

/** Credits and debits must move a strictly positive amount. */
export class InvalidAmountError extends DomainError {
  readonly code = 'INVALID_AMOUNT';

  constructor() {
    super('Amount must be greater than zero');
  }
}

export class AccountNotActiveError extends DomainError {
  readonly code = 'ACCOUNT_NOT_ACTIVE';

  constructor() {
    super('The account is not active');
  }
}

/** A credit that would push the balance past what the database can represent (BIGINT). */
export class BalanceLimitExceededError extends DomainError {
  readonly code = 'BALANCE_LIMIT_EXCEEDED';

  constructor() {
    super('The resulting balance exceeds the maximum supported amount');
  }
}

/**
 * Another operation held the account longer than LEDGER_LOCK_TIMEOUT_MS. Nothing was written, so
 * it is safe to retry; with an idempotency key the retry can never duplicate the operation.
 */
export class LedgerBusyError extends DomainError {
  readonly code = 'LEDGER_BUSY';

  constructor() {
    super('The account is busy with another operation; please retry shortly');
  }
}

/** The same idempotency key was already used on this account for a DIFFERENT operation. */
export class IdempotencyConflictError extends DomainError {
  readonly code = 'IDEMPOTENCY_CONFLICT';

  constructor() {
    super('The idempotency key was already used with different parameters');
  }
}

export class InvalidDateRangeError extends DomainError {
  readonly code = 'INVALID_DATE_RANGE';

  constructor() {
    super('"from" must not be later than "to"');
  }
}

export class InvalidPaginationError extends DomainError {
  readonly code = 'INVALID_PAGINATION';

  constructor() {
    super('page must be at least 1 and pageSize must be between 1 and 100');
  }
}

export class InvalidHistoryRangeError extends DomainError {
  readonly code = 'INVALID_HISTORY_RANGE';

  constructor() {
    super('days must be a whole number between 1 and 366');
  }
}

export class InvalidTimeZoneError extends DomainError {
  readonly code = 'INVALID_TIME_ZONE';

  constructor() {
    super('timeZone must be an IANA time zone name such as "America/Santo_Domingo"');
  }
}

/**
 * Internal signal between the persistence layer and the record use case: the UNIQUE constraint on
 * (account_id, idempotency_key) fired, i.e. a concurrent request stored the same key first.
 * NOT a DomainError on purpose: it never reaches a client; the use case retries once and then
 * answers from the stored entry.
 */
export class IdempotencyKeyTakenError extends Error {
  constructor() {
    super('Idempotency key already stored for this account');
    this.name = 'IdempotencyKeyTakenError';
  }
}
