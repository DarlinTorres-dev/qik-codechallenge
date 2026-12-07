import { randomUUID } from 'node:crypto';
import type { Money } from '../../../common/money/money';
import { type Account } from '../../accounts/domain/account';
import { IdempotencyKeyTakenError } from '../domain/ledger.errors';
import {
  LedgerCacheInvalidator,
  type LedgerSession,
  LedgerUnitOfWork,
  TransactionReadRepository,
} from '../domain/ports';
import type {
  BalanceSummary,
  LedgerTransaction,
  NewLedgerTransaction,
  PageRequest,
  TransactionFilter,
  TransactionPage,
} from '../domain/transaction';

export type FailurePoint = 'afterInsert' | 'afterUpdateBalance';

/**
 * Test double for the ledger persistence: the same contract as the PostgreSQL implementation,
 * including what matters for the use case, namely a REAL rollback (every change made inside
 * `run` is undone if the work throws) and the UNIQUE (account, idempotency key) rule.
 */
export class InMemoryLedger extends LedgerUnitOfWork {
  readonly accounts = new Map<string, Account>();
  entries: LedgerTransaction[] = [];
  /** Throws once, at the given point of the work, to prove that everything is rolled back. */
  failAt?: { point: FailurePoint; error: Error };
  /** When > 0, idempotency look-ups pretend to find nothing, as if a concurrent request were not yet visible. */
  blindLookups = 0;
  runs = 0;
  private clock = 0;

  addAccount(account: Account): Account {
    this.accounts.set(account.id, account);
    return account;
  }

  async run<T>(work: (session: LedgerSession) => Promise<T>): Promise<T> {
    this.runs++;
    const accountsBefore = new Map(this.accounts);
    const entriesBefore = [...this.entries];
    try {
      return await work(this.session());
    } catch (error) {
      this.accounts.clear();
      accountsBefore.forEach((account, id) => this.accounts.set(id, account));
      this.entries = entriesBefore;
      throw error;
    }
  }

  private session(): LedgerSession {
    const maybeFail = (point: FailurePoint): void => {
      if (this.failAt?.point === point) {
        const { error } = this.failAt;
        this.failAt = undefined;
        throw error;
      }
    };
    return {
      lockAccount: (ownerId, accountId) => {
        const account = this.accounts.get(accountId);
        return Promise.resolve(account && account.ownerId === ownerId ? account : null);
      },
      findByIdempotencyKey: (accountId, key) => {
        if (this.blindLookups > 0) {
          this.blindLookups--;
          return Promise.resolve(null);
        }
        return Promise.resolve(
          this.entries.find((e) => e.accountId === accountId && e.idempotencyKey === key) ?? null,
        );
      },
      insert: (entry: NewLedgerTransaction) => {
        const duplicate =
          entry.idempotencyKey !== null &&
          this.entries.some(
            (e) => e.accountId === entry.accountId && e.idempotencyKey === entry.idempotencyKey,
          );
        if (duplicate) {
          return Promise.reject(new IdempotencyKeyTakenError()); // what the UNIQUE constraint does
        }
        const stored: LedgerTransaction = {
          id: randomUUID(),
          ...entry,
          createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, this.clock++)),
        };
        this.entries.push(stored);
        maybeFail('afterInsert');
        return Promise.resolve(stored);
      },
      updateBalance: (accountId: string, balance: Money) => {
        const account = this.accounts.get(accountId);
        if (account) {
          this.accounts.set(accountId, { ...account, balance });
        }
        maybeFail('afterUpdateBalance');
        return Promise.resolve();
      },
    };
  }
}

/** Records every invalidation request, and can be told to fail (to prove a failure is contained). */
export class SpyLedgerCacheInvalidator extends LedgerCacheInvalidator {
  calls: { ownerId: string; accountId: string }[] = [];
  /** Snapshot of the ledger at each call: shows what was already committed when it was invoked. */
  seenEntries: number[] = [];
  failWith?: Error;

  constructor(private readonly ledger?: { entries: unknown[] }) {
    super();
  }

  entryRecorded(ownerId: string, accountId: string): Promise<void> {
    this.calls.push({ ownerId, accountId });
    this.seenEntries.push(this.ledger?.entries.length ?? -1);
    return this.failWith ? Promise.reject(this.failWith) : Promise.resolve();
  }
}

/** Records how it was called; returns a canned page and summary. */
export class SpyTransactionReadRepository extends TransactionReadRepository {
  pageCalls: { accountId: string; filter: TransactionFilter; page: PageRequest }[] = [];
  summaryCalls: string[] = [];
  summary: BalanceSummary | null = null;

  findPage(
    accountId: string,
    filter: TransactionFilter,
    page: PageRequest,
  ): Promise<TransactionPage> {
    this.pageCalls.push({ accountId, filter, page });
    return Promise.resolve({
      items: [],
      totalCount: 0,
      page: page.page,
      pageSize: page.pageSize,
      hasNextPage: false,
    });
  }

  summarize(accountId: string): Promise<BalanceSummary | null> {
    this.summaryCalls.push(accountId);
    return Promise.resolve(this.summary);
  }
}
