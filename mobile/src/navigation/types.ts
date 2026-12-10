import type { Currency } from '../domain/types';

export type AuthStackParamList = {
  Login: undefined;
  Register: undefined;
};

export type AppStackParamList = {
  Accounts: undefined;
  CreateAccount: undefined;
  AccountDetail: { accountId: string };
  NewTransaction: { accountId: string; accountName: string; currency: Currency };
  BalanceHistory: { accountId: string; accountName: string };
};
