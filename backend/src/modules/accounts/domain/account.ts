import type { Money } from '../../../common/money/money';

export enum AccountType {
  SAVINGS = 'SAVINGS',
  CHECKING = 'CHECKING',
}

export enum AccountStatus {
  ACTIVE = 'ACTIVE',
  CLOSED = 'CLOSED',
}

/** One currency per account; there is no conversion between currencies. */
export enum Currency {
  DOP = 'DOP',
  USD = 'USD',
}

export interface Account {
  id: string;
  /** Owner. Always taken from the verified JWT, never from client input. */
  ownerId: string;
  accountNumber: string;
  name: string;
  type: AccountType;
  currency: Currency;
  balance: Money;
  status: AccountStatus;
  createdAt: Date;
  updatedAt: Date;
}

/** Data needed to open an account. The balance always starts at zero. */
export interface NewAccount {
  ownerId: string;
  accountNumber: string;
  name: string;
  type: AccountType;
  currency: Currency;
}
