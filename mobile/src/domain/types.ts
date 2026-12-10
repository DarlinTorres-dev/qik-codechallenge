/** Mirrors the backend's GraphQL types. Money always travels as an exact decimal STRING. */
export type Currency = 'DOP' | 'USD';
export type AccountType = 'SAVINGS' | 'CHECKING';
export type AccountStatus = 'ACTIVE' | 'CLOSED';
export type TransactionType = 'CREDIT' | 'DEBIT';

export interface Account {
  id: string;
  accountNumber: string;
  name: string;
  type: AccountType;
  currency: Currency;
  balance: string;
  status: AccountStatus;
}

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
}

export interface Transaction {
  id: string;
  type: TransactionType;
  /** Always positive: the direction comes from `type`. */
  amount: string;
  balanceAfter: string;
  description: string | null;
  createdAt: string;
}

export interface TransactionPage {
  items: Transaction[];
  totalCount: number;
  page: number;
  pageSize: number;
  hasNextPage: boolean;
}

export interface BalanceSummary {
  accountId: string;
  currency: Currency;
  balance: string;
  totalCredits: string;
  totalDebits: string;
  transactionCount: number;
}

/** The balance at the END of one calendar day (in the device's time zone). */
export interface BalancePoint {
  /** "AAAA-MM-DD". */
  date: string;
  balance: string;
  entryCount: number;
}

export interface BalanceHistory {
  accountId: string;
  currency: Currency;
  timeZone: string;
  /** The balance when the first day shown begins. */
  openingBalance: string;
  /** One per day, oldest first, up to and including today. */
  points: BalancePoint[];
}

export interface TransactionFilter {
  type?: TransactionType;
  /** ISO 8601 instants, inclusive on both ends. */
  from?: string;
  to?: string;
}
