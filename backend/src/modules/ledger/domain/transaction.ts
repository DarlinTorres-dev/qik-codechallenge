import type { Money } from '../../../common/money/money';
import type { Currency } from '../../accounts/domain/account';

export enum TransactionType {
  CREDIT = 'CREDIT',
  DEBIT = 'DEBIT',
}

/** One immutable ledger entry. Entries are only ever appended, never edited or deleted. */
export interface LedgerTransaction {
  id: string;
  accountId: string;
  type: TransactionType;
  /** Always strictly positive; the direction is given by `type`. */
  amount: Money;
  /** Account balance right after this entry was applied: makes every entry auditable on its own. */
  balanceAfter: Money;
  description: string | null;
  idempotencyKey: string | null;
  createdAt: Date;
}

export interface NewLedgerTransaction {
  accountId: string;
  type: TransactionType;
  amount: Money;
  balanceAfter: Money;
  description: string | null;
  idempotencyKey: string | null;
}

export interface TransactionFilter {
  type?: TransactionType;
  /** Inclusive lower bound on the creation time. */
  from?: Date;
  /** Inclusive upper bound on the creation time, to the millisecond (see exclusiveEndOfMillisecond). */
  to?: Date;
}

export interface PageRequest {
  /** 1-based. */
  page: number;
  /** 1 to 100. */
  pageSize: number;
}

export interface TransactionPage {
  items: LedgerTransaction[];
  totalCount: number;
  page: number;
  pageSize: number;
  hasNextPage: boolean;
}

export interface BalanceSummary {
  accountId: string;
  currency: Currency;
  /** Current balance. Always equals totalCredits - totalDebits: every change goes through the ledger. */
  balance: Money;
  totalCredits: Money;
  totalDebits: Money;
  transactionCount: number;
}
