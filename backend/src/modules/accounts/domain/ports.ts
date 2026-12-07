import type { Account, NewAccount } from './account';

/** Ports implemented by the infrastructure layer (abstract classes double as Nest tokens). */
export abstract class AccountRepository {
  /** @throws AccountNumberTakenError when the account number collides (UNIQUE constraint). */
  abstract create(account: NewAccount): Promise<Account>;

  /** Accounts owned by `ownerId`, oldest first. */
  abstract findAllByOwner(ownerId: string): Promise<Account[]>;

  /** Ownership is part of the query: someone else's account is simply "not found" (null). */
  abstract findByIdAndOwner(id: string, ownerId: string): Promise<Account | null>;
}

export abstract class AccountNumberGenerator {
  abstract generate(): string;
}
