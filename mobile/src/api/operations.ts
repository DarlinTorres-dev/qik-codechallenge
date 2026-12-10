import { gql, type TypedDocumentNode } from '@apollo/client';
import type {
  Account,
  AccountType,
  BalanceHistory,
  BalanceSummary,
  Currency,
  Transaction,
  TransactionFilter,
  TransactionPage,
  TransactionType,
} from '../domain/types';

export const ACCOUNTS_QUERY: TypedDocumentNode<{ accounts: Account[] }> = gql`
  query Accounts {
    accounts {
      id
      accountNumber
      name
      type
      currency
      balance
      status
    }
  }
`;

/** One account plus its summary, read together so the header shows a consistent picture. */
export const ACCOUNT_DETAIL_QUERY: TypedDocumentNode<
  { account: Account; balanceSummary: BalanceSummary },
  { id: string }
> = gql`
  query AccountDetail($id: ID!) {
    account(id: $id) {
      id
      accountNumber
      name
      type
      currency
      balance
      status
    }
    balanceSummary(accountId: $id) {
      accountId
      currency
      balance
      totalCredits
      totalDebits
      transactionCount
    }
  }
`;

export const TRANSACTIONS_QUERY: TypedDocumentNode<
  { transactions: TransactionPage },
  { accountId: string; filter?: TransactionFilter; page: number; pageSize: number }
> = gql`
  query Transactions(
    $accountId: ID!
    $filter: TransactionFilterInput
    $page: Int!
    $pageSize: Int!
  ) {
    transactions(
      accountId: $accountId
      filter: $filter
      pagination: { page: $page, pageSize: $pageSize }
    ) {
      items {
        id
        type
        amount
        balanceAfter
        description
        createdAt
      }
      totalCount
      page
      pageSize
      hasNextPage
    }
  }
`;

export const CREATE_ACCOUNT_MUTATION: TypedDocumentNode<
  { createAccount: Account },
  { input: { name: string; type: AccountType; currency: Currency } }
> = gql`
  mutation CreateAccount($input: CreateAccountInput!) {
    createAccount(input: $input) {
      id
      accountNumber
      name
      type
      currency
      balance
      status
    }
  }
`;

export interface RecordTransactionVariables {
  input: {
    accountId: string;
    type: TransactionType;
    amount: string;
    description?: string;
    idempotencyKey: string;
  };
}

export const RECORD_TRANSACTION_MUTATION: TypedDocumentNode<
  { recordTransaction: Transaction & { accountId: string } },
  RecordTransactionVariables
> = gql`
  mutation RecordTransaction($input: RecordTransactionInput!) {
    recordTransaction(input: $input) {
      id
      accountId
      type
      amount
      balanceAfter
      description
      createdAt
    }
  }
`;

/**
 * The closing balance of each day for the last `days` days. The API cuts the days in `timeZone`
 * (the device's), so "today" for the user is today for the app.
 */
export const BALANCE_HISTORY_QUERY: TypedDocumentNode<
  { balanceHistory: BalanceHistory },
  { accountId: string; days: number; timeZone: string }
> = gql`
  query BalanceHistory($accountId: ID!, $days: Int!, $timeZone: String!) {
    balanceHistory(accountId: $accountId, days: $days, timeZone: $timeZone) {
      accountId
      currency
      timeZone
      openingBalance
      points {
        date
        balance
        entryCount
      }
    }
  }
`;
