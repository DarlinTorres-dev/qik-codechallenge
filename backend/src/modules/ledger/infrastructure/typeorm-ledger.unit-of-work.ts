import { DataSource, type EntityManager, QueryFailedError } from 'typeorm';
import { Money } from '../../../common/money/money';
import type { Account } from '../../accounts/domain/account';
import { AccountEntity } from '../../accounts/infrastructure/account.entity';
import { toAccount } from '../../accounts/infrastructure/typeorm-account.repository';
import { IdempotencyKeyTakenError, LedgerBusyError } from '../domain/ledger.errors';
import { LedgerSession, LedgerUnitOfWork } from '../domain/ports';
import type { LedgerTransaction, NewLedgerTransaction } from '../domain/transaction';
import { TransactionEntity } from './transaction.entity';
import { toLedgerTransaction } from './transaction.mapper';

const PG_UNIQUE_VIOLATION = '23505';
const PG_LOCK_NOT_AVAILABLE = '55P03'; // raised when lock_timeout expires
const IDEMPOTENCY_CONSTRAINT = 'UQ_transactions_account_idempotency_key';
const DEFAULT_LOCK_TIMEOUT_MS = 5000;

/** Built by a factory in LedgerModule (it takes the configured lock timeout, which Nest cannot inject). */
export class TypeOrmLedgerUnitOfWork extends LedgerUnitOfWork {
  constructor(
    private readonly dataSource: DataSource,
    private readonly lockTimeoutMs: number = DEFAULT_LOCK_TIMEOUT_MS,
  ) {
    super();
  }

  run<T>(work: (session: LedgerSession) => Promise<T>): Promise<T> {
    // READ COMMITTED is enough: the account row lock, not the isolation level, serializes
    // concurrent operations on one account, and each statement sees the latest committed data.
    // If `work` throws, TypeORM rolls the whole transaction back.
    return this.dataSource.transaction('READ COMMITTED', async (manager) => {
      // A bounded wait for the account lock: without it, a stuck transaction would leave every
      // other request for that account waiting (each holding a pooled connection) indefinitely.
      // set_config(..., true) is the parameterizable form of SET LOCAL: it lasts only for THIS
      // transaction, so it cannot leak into whichever request reuses the pooled connection next.
      await manager.query(`SELECT set_config('lock_timeout', $1, true)`, [
        `${this.lockTimeoutMs}ms`,
      ]);
      return work(new TypeOrmLedgerSession(manager));
    });
  }
}

class TypeOrmLedgerSession implements LedgerSession {
  constructor(private readonly manager: EntityManager) {}

  async lockAccount(ownerId: string, accountId: string): Promise<Account | null> {
    // `FOR UPDATE`, owner-scoped in the same query: someone else's account is "not found".
    try {
      const entity = await this.manager.findOne(AccountEntity, {
        where: { id: accountId, userId: ownerId },
        lock: { mode: 'pessimistic_write' },
      });
      return entity ? toAccount(entity) : null;
    } catch (error) {
      if (isLockTimeout(error)) {
        throw new LedgerBusyError(); // nothing was written: the whole transaction rolls back
      }
      throw error;
    }
  }

  async findByIdempotencyKey(accountId: string, key: string): Promise<LedgerTransaction | null> {
    const entity = await this.manager.findOneBy(TransactionEntity, {
      accountId,
      idempotencyKey: key,
    });
    return entity ? toLedgerTransaction(entity) : null;
  }

  async insert(entry: NewLedgerTransaction): Promise<LedgerTransaction> {
    try {
      const saved = await this.manager.save(
        this.manager.create(TransactionEntity, {
          accountId: entry.accountId,
          type: entry.type,
          amount: entry.amount.cents,
          balanceAfter: entry.balanceAfter.cents,
          description: entry.description,
          idempotencyKey: entry.idempotencyKey,
        }),
      );
      return toLedgerTransaction(saved);
    } catch (error) {
      if (isIdempotencyViolation(error)) {
        throw new IdempotencyKeyTakenError();
      }
      throw error;
    }
  }

  async updateBalance(accountId: string, balance: Money): Promise<void> {
    await this.manager
      .createQueryBuilder()
      .update(AccountEntity)
      // clock_timestamp(), like created_at: the timestamp reflects the real moment of the write.
      .set({ balance: balance.cents, updatedAt: () => 'clock_timestamp()' })
      .where('id = :accountId', { accountId })
      .execute();
  }
}

function isLockTimeout(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code === PG_LOCK_NOT_AVAILABLE
  );
}

function isIdempotencyViolation(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const driverError = error.driverError as { code?: string; constraint?: string } | undefined;
  return (
    driverError?.code === PG_UNIQUE_VIOLATION && driverError.constraint === IDEMPOTENCY_CONSTRAINT
  );
}
