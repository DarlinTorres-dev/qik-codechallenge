import { render, screen } from '@testing-library/react-native';
import { StyleSheet, Text } from 'react-native';
import { dailyBalances } from '../domain/balance-history';
import type { BalanceHistory, BalancePoint } from '../domain/types';
import { colors } from '../ui/theme';
import { BalanceChart } from './BalanceChart';
import { BalanceHistorySummary } from './BalanceHistorySummary';
import { DailyBalanceRow } from './DailyBalanceRow';

const point = (date: string, balance: string, entryCount = 0): BalancePoint => ({
  date,
  balance,
  entryCount,
});

const history = (overrides: Partial<BalanceHistory> = {}): BalanceHistory => ({
  accountId: 'a1',
  currency: 'USD',
  timeZone: 'America/Santo_Domingo',
  openingBalance: '69.75',
  points: [point('2026-12-07', '79.80', 2), point('2026-12-08', '79.80')],
  ...overrides,
});

describe('BalanceChart', () => {
  const points = [
    point('2026-12-06', '0.00'),
    point('2026-12-07', '50.00', 1),
    point('2026-12-08', '100.00', 1),
  ];

  it('is ONE image for screen readers, with the description it is given and its two end dates', async () => {
    await render(
      <BalanceChart accessibilityLabel="Evolución: de US$ 0.00 a US$ 100.00" points={points} />,
    );

    expect(screen.getByRole('image', { name: 'Evolución: de US$ 0.00 a US$ 100.00' })).toBeTruthy();
    expect(screen.getByText('06/12/2026')).toBeTruthy();
    expect(screen.getByText('08/12/2026')).toBeTruthy();
  });

  it('draws one bar per day, scaled from zero: half of the highest balance is half as tall', async () => {
    await render(<BalanceChart accessibilityLabel="x" points={points} />);

    const bars = screen.getAllByTestId('balance-bar');
    expect(bars).toHaveLength(3);
    expect(StyleSheet.flatten(bars[1]?.props.style).height).toBe('50%');
    expect(StyleSheet.flatten(bars[2]?.props.style).height).toBe('100%');
  });

  it('draws a zero balance as a thin tick, not as nothing', async () => {
    await render(<BalanceChart accessibilityLabel="x" points={points} />);

    const tick = StyleSheet.flatten(screen.getAllByTestId('balance-bar')[0]?.props.style);
    expect(tick.height).toBe(2);
  });

  it('highlights today, the last bar, and only that one', async () => {
    await render(<BalanceChart accessibilityLabel="x" points={points} />);

    const colorsOf = screen
      .getAllByTestId('balance-bar')
      .map((bar) => StyleSheet.flatten(bar.props.style).backgroundColor);
    expect(colorsOf[2]).toBe(colors.accent);
    expect(colorsOf.filter((color) => color === colors.accent)).toHaveLength(1);
  });

  it('draws nothing for no days', async () => {
    await render(<BalanceChart accessibilityLabel="x" points={[]} />);

    expect(screen.queryByTestId('balance-bar')).toBeNull();
  });
});

describe('DailyBalanceRow', () => {
  const rowFor = (opening: string, points: BalancePoint[], index: number) => {
    const day = dailyBalances(opening, points)[index];
    if (!day) {
      throw new Error('no such day');
    }
    return day;
  };

  it('shows the day, its entries, the exact closing balance and a rise with a plus sign', async () => {
    const day = rowFor('69.75', [point('2026-12-08', '79.80', 2)], 0);
    await render(<DailyBalanceRow currency="USD" day={day} />);

    expect(screen.getByText('08/12/2026')).toBeTruthy();
    expect(screen.getByText('2 movimientos')).toBeTruthy();
    expect(screen.getByText('US$ 79.80')).toBeTruthy();
    expect(screen.getByText('+ US$ 10.05')).toBeTruthy();
  });

  it('shows a fall with a minus sign, in the currency of the account', async () => {
    const day = rowFor('100.00', [point('2026-12-08', '99.99', 1)], 0);
    await render(<DailyBalanceRow currency="DOP" day={day} />);

    expect(screen.getByText('1 movimiento')).toBeTruthy();
    expect(screen.getByText('RD$ 99.99')).toBeTruthy();
    expect(screen.getByText('− RD$ 0.01')).toBeTruthy();
    expect(screen.queryByText(/US\$/)).toBeNull();
  });

  it('shows no change line for a day on which the balance did not move', async () => {
    const day = rowFor('5.00', [point('2026-12-08', '5.00')], 0);
    await render(<DailyBalanceRow currency="USD" day={day} />);

    expect(screen.getByText('Sin movimientos')).toBeTruthy();
    expect(screen.getByText('US$ 5.00')).toBeTruthy();
    expect(screen.queryByText(/^[+−] /)).toBeNull();
  });

  it('is read as one item', async () => {
    const day = rowFor('0.00', [point('2026-12-08', '1.00', 1)], 0);
    await render(<DailyBalanceRow currency="USD" day={day} />);

    expect(screen.getByTestId('daily-balance-row').props.accessible).toBe(true);
  });
});

describe('BalanceHistorySummary', () => {
  it("shows the account, the current balance (today's close), where it started and how far it moved", async () => {
    await render(<BalanceHistorySummary accountName="Viajes" history={history()} />);

    expect(screen.getByText('Viajes')).toBeTruthy();
    expect(screen.getByText('Saldo actual')).toBeTruthy();
    expect(screen.getByText('US$ 79.80')).toBeTruthy();
    expect(screen.getByText('Saldo inicial')).toBeTruthy();
    expect(screen.getByText('US$ 69.75')).toBeTruthy();
    expect(screen.getByText('Variación')).toBeTruthy();
    expect(screen.getByText('+ US$ 10.05')).toBeTruthy();
  });

  it('shows a loss as a minus and no change as a plain zero', async () => {
    const { rerender } = await render(
      <BalanceHistorySummary
        accountName="Viajes"
        history={history({ openingBalance: '100.00', points: [point('2026-12-08', '99.99')] })}
      />,
    );
    expect(screen.getByText('− US$ 0.01')).toBeTruthy();

    await rerender(
      <BalanceHistorySummary
        accountName="Viajes"
        history={history({ openingBalance: '5.00', points: [point('2026-12-08', '5.00')] })}
      />,
    );
    expect(screen.getByText('Variación')).toBeTruthy();
    expect(screen.getByText('US$ 0.00')).toBeTruthy();
  });

  it('shows only the header, never an amount, until the history has loaded', async () => {
    await render(
      <BalanceHistorySummary accountName="Viajes" placeholder={<Text>cargando figuras</Text>} />,
    );

    expect(screen.getByText('Viajes')).toBeTruthy();
    expect(screen.getByText('cargando figuras')).toBeTruthy();
    expect(screen.queryByText(/US\$|RD\$/)).toBeNull();
    expect(screen.queryByText('Saldo actual')).toBeNull();
  });
});
