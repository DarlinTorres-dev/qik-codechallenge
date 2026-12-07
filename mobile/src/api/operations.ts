import { gql, type TypedDocumentNode } from '@apollo/client';
import type { Account } from '../domain/types';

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
