import { Injectable } from '@nestjs/common';
import type { Money } from '../../../common/money/money';
import { AccountNotFoundError } from '../../accounts/domain/account.errors';
import { IdempotencyConflictError, IdempotencyKeyTakenError } from '../domain/ledger.errors';
import { LedgerPolicy } from '../domain/ledger-policy';
import { LedgerUnitOfWork } from '../domain/ports';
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

@Injectable()
export class RecordTransactionUseCase {
  constructor(private readonly unitOfWork: LedgerUnitOfWork) {}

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
    try {
      return await this.attempt(command);
    } catch (error) {
      if (error instanceof IdempotencyKeyTakenError) {
        return this.attempt(command); // the winner is committed now: this pass replays or conflicts
      }
      throw error;
    }
  }

  private attempt(command: RecordTransactionCommand): Promise<LedgerTransaction> {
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
          return existing; // a retry: answered from the original, even if funds changed since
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
      return entry;
    });
  }
}

/** Surrounding whitespace is dropped and a blank description is stored as "no description". */
function normalizeDescription(description: string | null | undefined): string | null {
  const trimmed = description?.trim();
  return trimmed ? trimmed : null;
}
