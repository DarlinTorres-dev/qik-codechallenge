import { fireEvent, render, screen } from '@testing-library/react-native';
import { StyleSheet } from 'react-native';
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

describe('AccountListItem: balances around digit-count boundaries', () => {
  // 9 -> 99 -> 100 -> 999 -> 1000 change the number of digits (and the thousands separator).
  const BALANCES = [
    ['9', '9.00'],
    ['9.5', '9.50'],
    ['99', '99.00'],
    ['99.99', '99.99'],
    ['100', '100.00'],
    ['100.5', '100.50'],
    ['999', '999.00'],
    ['999.99', '999.99'],
    ['1000', '1,000.00'],
    ['1000.01', '1,000.01'],
    ['12345.67', '12,345.67'],
  ] as const;

  it.each(
    BALANCES.flatMap(
      ([balance, shown]) =>
        [
          ['USD', 'US$', balance, shown],
          ['DOP', 'RD$', balance, shown],
        ] as const,
    ),
  )(
    '%s %s: balance %s is shown as %s, complete and never truncated',
    async (currency, symbol, balance, shown) => {
      await render(
        <AccountListItem account={{ ...account, currency, balance }} onPress={jest.fn()} />,
      );

      const amount = screen.getByText(`${symbol} ${shown}`);
      expect(amount).toBeTruthy();
      // The figure must never be cut by code: no line limit, no ellipsis.
      expect(amount.props.numberOfLines).toBeUndefined();
      expect(amount.props.ellipsizeMode).toBeUndefined();
    },
  );

  // Regression: on Android the native text view re-lays the text out at draw time. When the
  // balance was a shrink-to-fit box between the name and the chevron, a fraction of a pixel of
  // difference made it wrap at the space and the one-line box clipped the figures away
  // ("US$ 100.00" showed nothing; "US$ 99.00" happened to fit). The balance must span the card.
  it.each(
    BALANCES.flatMap(
      ([balance, shown]) =>
        [
          ['USD', 'US$', balance, shown],
          ['DOP', 'RD$', balance, shown],
        ] as const,
    ),
  )(
    '%s %s: balance %s gets the full card width, never squeezed into a row',
    async (currency, symbol, balance, shown) => {
      await render(
        <AccountListItem account={{ ...account, currency, balance }} onPress={jest.fn()} />,
      );

      const amount = screen.getByText(`${symbol} ${shown}`);
      const box = nearestHostView(amount);
      // A direct child of the card itself...
      expect(box).toBe(screen.getByRole('button'));
      // ...which lays its children out in a column and stretches them to its full width...
      const card = StyleSheet.flatten(box?.props.style);
      expect(card.flexDirection ?? 'column').toBe('column');
      expect(card.alignItems ?? 'stretch').toBe('stretch');
      // ...and the amount does not opt out of that stretch.
      expect(StyleSheet.flatten(amount.props.style).alignSelf ?? 'auto').toBe('auto');
    },
  );
});

/** The closest native View above an element (skipping composite components like Typography). */
type Element = ReturnType<typeof screen.getByText>;

function nearestHostView(element: Element): Element | null {
  let node = element.parent;
  while (node && node.type !== 'View') {
    node = node.parent;
  }
  return node;
}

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
