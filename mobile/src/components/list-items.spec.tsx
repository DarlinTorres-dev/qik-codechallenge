import { fireEvent, render, screen } from '@testing-library/react-native';
import type { Account, Transaction } from '../domain/types';
import { AccountListItem } from './AccountListItem';
import { TransactionListItem } from './TransactionListItem';

const account: Account = {
  id: 'a1',
  accountNumber: '123456789012',
  name: 'Cuenta principal',
  type: 'SAVINGS',
  currency: 'DOP',
  balance: '1500.5',
  status: 'ACTIVE',
};

const entry = (extra: Partial<Transaction> = {}): Transaction => ({
  id: 't1',
  type: 'CREDIT',
  amount: '10',
  balanceAfter: '110',
  description: null,
  createdAt: new Date(2026, 11, 7, 10, 30).toISOString(),
  ...extra,
});

describe('AccountListItem', () => {
  it('shows the name, the type and number, and the exact balance, and opens on tap', async () => {
    const onPress = jest.fn();
    await render(<AccountListItem account={account} onPress={onPress} />);

    expect(screen.getByText('Cuenta principal')).toBeTruthy();
    expect(screen.getByText('Ahorros · 123456789012')).toBeTruthy();
    expect(screen.getByText('RD$ 1,500.50')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe('AccountListItem (USD)', () => {
  it('shows the balance of a dollar account in US$, never in pesos', async () => {
    await render(
      <AccountListItem
        account={{ ...account, currency: 'USD', balance: '250' }}
        onPress={jest.fn()}
      />,
    );

    expect(screen.getByText('US$ 250.00')).toBeTruthy();
    expect(screen.queryByText(/RD\$/)).toBeNull();
  });
});

describe('TransactionListItem', () => {
  it('shows a credit with a plus sign, its note and the balance after it', async () => {
    await render(
      <TransactionListItem currency="DOP" entry={entry({ description: 'Depósito de nómina' })} />,
    );

    expect(screen.getByText('Crédito')).toBeTruthy();
    expect(screen.getByText('+ RD$ 10.00')).toBeTruthy();
    expect(screen.getByText('Depósito de nómina')).toBeTruthy();
    expect(screen.getByText('Saldo RD$ 110.00')).toBeTruthy();
  });

  it('shows a debit with a minus sign and no note line when there is none', async () => {
    await render(
      <TransactionListItem currency="USD" entry={entry({ type: 'DEBIT', amount: '5.5' })} />,
    );

    expect(screen.getByText('Débito')).toBeTruthy();
    expect(screen.getByText('− US$ 5.50')).toBeTruthy();
    expect(screen.queryByText('Depósito de nómina')).toBeNull();
  });
});
