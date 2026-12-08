import type { Account, AccountType } from './types';

export const ACCOUNT_TYPE_LABEL: Record<AccountType, string> = {
  SAVINGS: 'Ahorros',
  CHECKING: 'Corriente',
};

/** "Ahorros · 123456789012": how an account is described under its name. */
export function accountSubtitle(account: Pick<Account, 'type' | 'accountNumber'>): string {
  return `${ACCOUNT_TYPE_LABEL[account.type]} · ${account.accountNumber}`;
}
