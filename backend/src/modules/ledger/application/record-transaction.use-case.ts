import { Injectable, Logger } from '@nestjs/common';
import type { Money } from '../../../common/money/money';
import { AccountNotFoundError } from '../../accounts/domain/account.errors';
import { IdempotencyConflictError, IdempotencyKeyTakenError } from '../domain/ledger.errors';
import { LedgerPolicy } from '../domain/ledger-policy';
import { LedgerCacheInvalidator, LedgerUnitOfWork } from '../domain/ports';
import type { LedgerTransaction, TransactionType } from '../domain/transaction';

export interface RecordTransactionCommand {
  /** From the verified JWT, never from client input. */
  ownerId: string;
  accountId: string;
  type: TransactionType;
  amount: Money;
  description?: string | null;
  /** When present, makes the operation safe to retry: see `execute`. */
  idempotencyKey?: string | null;
}

/** An entry together with whether THIS call created it (false: an idempotent replay). */
interface Outcome {
  entry: LedgerTransaction;
  created: boolean;
}

@Injectable()
export class RecordTransactionUseCase {
  private readonly logger = new Logger(RecordTransactionUseCase.name);

  constructor(
    private readonly unitOfWork: LedgerUnitOfWork,
    private readonly caches: LedgerCacheInvalidator,
  ) {}

  /**
   * Applies a credit or a debit to one of the caller's accounts, atomically.
   *
   * Inside ONE PostgreSQL transaction: lock the account row (owner-scoped) -> look up the
   * idempotency key -> apply the business rules -> insert the entry -> update the balance. Any
   * failure rolls everything back. The balance is always read from PostgreSQL under that lock;
   * no cache is ever consulted to validate it.
   *
   * Idempotency (only when a key is given), per account:
   *  - same key, same content -> the ORIGINAL entry is returned and nothing new is written;
   *  - same key, different content -> IdempotencyConflictError.
   * Concurrent requests with the same key are serialized by the account lock, and the UNIQUE
   * constraint (account_id, idempotency_key) is the backstop: if it ever fires, the operation is
   * retried once and then answers from the entry that won.
   *
   * @throws AccountNotFoundError for a missing account AND for one owned by someone else.
   */
  async execute(command: RecordTransactionCommand): Promise<LedgerTransaction> {
    const { entry, created } = await this.applyWithRetry(command);
    if (created) {
      await this.invalidateCaches(command); // only after the COMMIT, and only if something changed
    }
    return entry;
  }

  private async applyWithRetry(command: RecordTransactionCommand): Promise<Outcome> {
    try {
      return await this.attempt(command);
    } catch (error) {
      if (error instanceof IdempotencyKeyTakenError) {
        return this.attempt(command); // the winner is committed now: this pass replays or conflicts
      }
      throw error;
    }
  }

  /**
   * The database transaction has committed: the operation is a fact. Dropping the derived read data
   * it made stale is best effort and must NEVER fail the request or touch the stored result.
   */
  private async invalidateCaches(command: RecordTransactionCommand): Promise<void> {
    try {
      await this.caches.entryRecorded(command.ownerId, command.accountId);
    } catch (error) {
      this.logger.error(
        `Cache invalidation after a committed entry failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
    }
  }

  private attempt(command: RecordTransactionCommand): Promise<Outcome> {
    const description = normalizeDescription(command.description);
    const idempotencyKey = command.idempotencyKey ?? null;

    return this.unitOfWork.run(async (session) => {
      const account = await session.lockAccount(command.ownerId, command.accountId);
      if (!account) {
        throw new AccountNotFoundError();
      }

      // Looked up only among THIS (locked, owned) account's entries: nothing of other accounts leaks.
      if (idempotencyKey !== null) {
        const existing = await session.findByIdempotencyKey(account.id, idempotencyKey);
        if (existing) {
          const sameOperation =
            existing.type === command.type &&
            existing.amount.equals(command.amount) &&
            existing.description === description;
          if (!sameOperation) {
            throw new IdempotencyConflictError();
          }
          // a retry: answered from the original, even if funds changed since; nothing was written
          return { entry: existing, created: false };
        }
      }

      const balanceAfter = LedgerPolicy.apply(account, command.type, command.amount);
      const entry = await session.insert({
        accountId: account.id,
        type: command.type,
        amount: command.amount,
        balanceAfter,
        description,
        idempotencyKey,
      });
      await session.updateBalance(account.id, balanceAfter);
      return { entry, created: true };
    });
  }
}

/** Surrounding whitespace is dropped and a blank description is stored as "no description". */
function normalizeDescription(description: string | null | undefined): string | null {
  const trimmed = description?.trim();
  return trimmed ? trimmed : null;
}
