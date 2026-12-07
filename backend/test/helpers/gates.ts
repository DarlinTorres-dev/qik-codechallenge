import { Account, type NewAccount } from '../../src/modules/accounts/domain/account';
import { AccountRepository } from '../../src/modules/accounts/domain/ports';
import { TransactionReadRepository } from '../../src/modules/ledger/domain/ports';
import type {
  BalanceSummary,
  PageRequest,
  TransactionFilter,
  TransactionPage,
} from '../../src/modules/ledger/domain/transaction';

/**
 * Pauses ONE read right after it has read the database and before it returns. That is exactly the
 * moment that makes a cache race possible: the reader holds a value that is about to become old.
 *
 * Usage: arm(); start the read; `await reached` (the reader now holds its database value and is
 * waiting); perform the write; open(); the reader finishes with the value it read BEFORE the write.
 */
export class Gate {
  private armed = false;
  private signalReached!: () => void;
  private openGate!: () => void;
  private opened!: Promise<void>;
  reached!: Promise<void>;

  arm(): void {
    this.armed = true;
    this.reached = new Promise<void>((resolve) => (this.signalReached = resolve));
    this.opened = new Promise<void>((resolve) => (this.openGate = resolve));
  }

  open(): void {
    this.openGate();
  }

  /** Called by the decorated repository after it read from the database. */
  async pass(): Promise<void> {
    if (!this.armed) {
      return;
    }
    this.armed = false; // only the first read is paused
    this.signalReached();
    await this.opened;
  }
}

/** Wraps the real PostgreSQL summary query and holds the (old) result at the gate. */
export class GatedTransactionReadRepository extends TransactionReadRepository {
  constructor(
    private readonly inner: TransactionReadRepository,
    private readonly gate: Gate,
  ) {
    super();
  }

  findPage(
    accountId: string,
    filter: TransactionFilter,
    page: PageRequest,
  ): Promise<TransactionPage> {
    return this.inner.findPage(accountId, filter, page);
  }

  async summarize(accountId: string): Promise<BalanceSummary | null> {
    const result = await this.inner.summarize(accountId); // reads PostgreSQL now...
    await this.gate.pass(); // ...and is held here while a write happens
    return result;
  }
}

/** Wraps the real PostgreSQL account list query and holds the (old) result at the gate. */
export class GatedAccountRepository extends AccountRepository {
  constructor(
    private readonly inner: AccountRepository,
    private readonly gate: Gate,
  ) {
    super();
  }

  create(account: NewAccount): Promise<Account> {
    return this.inner.create(account);
  }

  async findAllByOwner(ownerId: string): Promise<Account[]> {
    const result = await this.inner.findAllByOwner(ownerId);
    await this.gate.pass();
    return result;
  }

  findByIdAndOwner(id: string, ownerId: string): Promise<Account | null> {
    return this.inner.findByIdAndOwner(id, ownerId);
  }
}
