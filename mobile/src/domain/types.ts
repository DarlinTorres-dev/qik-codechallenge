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
