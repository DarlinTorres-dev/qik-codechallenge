import { StyleSheet, View } from 'react-native';
import { type DailyBalance, formatDay } from '../domain/balance-history';
import type { Currency } from '../domain/types';
import { cardStyle, MoneyText, Typography } from '../ui/components';
import { spacing } from '../ui/theme';

interface DailyBalanceRowProps {
  day: DailyBalance;
  currency: Currency;
}

function entriesLabel(count: number): string {
  if (count === 0) {
    return 'Sin movimientos';
  }
  return count === 1 ? '1 movimiento' : `${count} movimientos`;
}

/**
 * One day: its closing balance and what the day changed. Stacked lines, each as wide as the card:
 * an amount squeezed between siblings in a row can be wrapped and clipped by Android's text view.
 */
export function DailyBalanceRow({ day, currency }: DailyBalanceRowProps) {
  const { point, change } = day;
  return (
    <View accessible style={styles.row} testID="daily-balance-row">
      <Typography variant="bodyStrong">{formatDay(point.date)}</Typography>
      <Typography tone="secondary" variant="caption">
        {entriesLabel(point.entryCount)}
      </Typography>
      <MoneyText amount={point.balance} currency={currency} style={styles.balance} />
      {change.direction ? (
        <MoneyText
          amount={change.amount}
          currency={currency}
          direction={change.direction}
          tone={change.direction === 'credit' ? 'positive' : 'negative'}
          variant="label"
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { ...cardStyle, gap: 2, marginHorizontal: spacing.md, marginTop: spacing.sm },
  balance: { marginTop: spacing.xs },
});
