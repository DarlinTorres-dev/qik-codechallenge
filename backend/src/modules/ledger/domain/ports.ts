import type { Money } from '../../../common/money/money';
import type { Account } from '../../accounts/domain/account';
import type { BalanceHistory, BalanceHistoryRequest } from './balance-history';
import type {
  BalanceSummary,
  LedgerTransaction,
  NewLedgerTransaction,
  PageRequest,
  TransactionFilter,
  TransactionPage,
} from './transaction';

/**
 * Everything the record use case may do INSIDE one database transaction. The session is only
 * valid within `LedgerUnitOfWork.run`; if `work` throws, every change made through it is rolled
 * back. There is deliberately no update or delete of ledger entries: they are append-only.
 */
export interface LedgerSession {
  /**
   * Reads the account WITH a row lock (`SELECT ... FOR UPDATE`), filtered by owner. Concurrent
   * operations on the same account wait here, so they apply one after another.
   * Returns null when the account does not exist or belongs to someone else.
   */
  lockAccount(ownerId: string, accountId: string): Promise<Account | null>;

  findByIdempotencyKey(accountId: string, key: string): Promise<LedgerTransaction | null>;

  /** @throws IdempotencyKeyTakenError when (account, key) already exists (UNIQUE constraint). */
  insert(entry: NewLedgerTransaction): Promise<LedgerTransaction>;

  /** Sets the balance and `updated_at` of an account locked in this session. */
  updateBalance(accountId: string, balance: Money): Promise<void>;
}

export abstract class LedgerUnitOfWork {
  /** Runs `work` in ONE PostgreSQL transaction: commit if it resolves, rollback if it throws. */
  abstract run<T>(work: (session: LedgerSession) => Promise<T>): Promise<T>;
}

/**
 * Drops the derived read data (cached summaries and account lists) that a new ledger entry made
 * stale. Called only AFTER the database transaction has committed, never inside it.
 * Contract: it must never throw. The entry is already stored, so a failure here (e.g. Redis down)
 * is handled and logged by the implementation, not turned into an error for the caller.
 */
export abstract class LedgerCacheInvalidator {
  abstract entryRecorded(ownerId: string, accountId: string): Promise<void>;
}

/** Read side. Callers must already have verified that the account belongs to the user. */
export abstract class TransactionReadRepository {
  /** Newest first (created_at DESC, id DESC). */
  abstract findPage(
    accountId: string,
    filter: TransactionFilter,
    page: PageRequest,
  ): Promise<TransactionPage>;

  /** Balance and totals read in a single statement, hence from one consistent snapshot. */
  abstract summarize(accountId: string): Promise<BalanceSummary | null>;
}

/**
 * Read side of the balance history. Like TransactionReadRepository, callers must already have
 * verified that the account belongs to the user. A separate port on purpose: it is a different
 * read model, and the implementations of the existing port stay untouched.
 */
export abstract class BalanceHistoryRepository {
  /**
   * The closing balance of each day, read in ONE statement (hence from one consistent snapshot).
   * Returns null when the account does not exist.
   * @throws InvalidTimeZoneError when the database does not know the time zone.
   */
  abstract find(accountId: string, request: BalanceHistoryRequest): Promise<BalanceHistory | null>;
}
