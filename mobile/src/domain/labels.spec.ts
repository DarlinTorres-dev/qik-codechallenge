import { ACCOUNT_TYPE_LABEL, accountSubtitle } from './labels';

describe('account labels', () => {
  it('names both account types in Spanish', () => {
    expect(ACCOUNT_TYPE_LABEL).toEqual({ SAVINGS: 'Ahorros', CHECKING: 'Corriente' });
  });

  it('describes an account by type and number', () => {
    expect(accountSubtitle({ type: 'SAVINGS', accountNumber: '123456789012' })).toBe(
      'Ahorros · 123456789012',
    );
    expect(accountSubtitle({ type: 'CHECKING', accountNumber: '210987654321' })).toBe(
      'Corriente · 210987654321',
    );
  });
});
