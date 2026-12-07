import { randomUUID } from 'node:crypto';
import { Money } from '../../../common/money/money';
import { type Account, AccountStatus, type NewAccount } from '../domain/account';
import { AccountNumberTakenError } from '../domain/account.errors';
import { AccountNumberGenerator, AccountRepository } from '../domain/ports';

/** Test double for the AccountRepository port: same contract, no database. */
export class InMemoryAccountRepository extends AccountRepository {
  readonly stored: Account[] = [];
  createCalls = 0;
  private clock = 0;

  create(newAccount: NewAccount): Promise<Account> {
    this.createCalls++;
    if (this.stored.some((account) => account.accountNumber === newAccount.accountNumber)) {
      return Promise.reject(new AccountNumberTakenError());
    }
    const moment = new Date(Date.UTC(2026, 0, 1, 0, 0, this.clock++));
    const account: Account = {
      id: randomUUID(),
      ownerId: newAccount.ownerId,
      accountNumber: newAccount.accountNumber,
      name: newAccount.name,
      type: newAccount.type,
      currency: newAccount.currency,
      balance: Money.ZERO,
      status: AccountStatus.ACTIVE,
      createdAt: moment,
      updatedAt: moment,
    };
    this.stored.push(account);
    return Promise.resolve(account);
  }

  findAllByOwner(ownerId: string): Promise<Account[]> {
    return Promise.resolve(
      this.stored
        .filter((account) => account.ownerId === ownerId)
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    );
  }

  findByIdAndOwner(id: string, ownerId: string): Promise<Account | null> {
    return Promise.resolve(
      this.stored.find((account) => account.id === id && account.ownerId === ownerId) ?? null,
    );
  }
}

/** Returns the given numbers in order, so tests can force collisions. */
export class SequenceAccountNumberGenerator extends AccountNumberGenerator {
  calls = 0;

  constructor(private readonly numbers: string[]) {
    super();
  }

  generate(): string {
    const next = this.numbers[Math.min(this.calls, this.numbers.length - 1)];
    this.calls++;
    return next ?? '000000000000';
  }
}
