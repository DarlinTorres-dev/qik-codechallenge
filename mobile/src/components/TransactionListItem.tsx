import { StyleSheet, View } from 'react-native';
import { formatDateTime } from '../domain/date-filter';
import { formatMoney } from '../domain/money';
import type { Currency, Transaction } from '../domain/types';
import { cardStyle, MoneyText, Typography } from '../ui/components';
import { colors, radii, spacing } from '../ui/theme';

const BADGE_SIZE = 36;

interface TransactionListItemProps {
  entry: Transaction;
  currency: Currency;
}

export function TransactionListItem({ entry, currency }: TransactionListItemProps) {
  const credit = entry.type === 'CREDIT';
  return (
    <View accessible style={styles.row}>
      <View aria-hidden style={[styles.badge, credit ? styles.badgeCredit : styles.badgeDebit]}>
        <Typography tone={credit ? 'positive' : 'negative'} variant="bodyStrong">
          {credit ? '↓' : '↑'}
        </Typography>
      </View>
      <View style={styles.text}>
        <Typography variant="bodyStrong">{credit ? 'Crédito' : 'Débito'}</Typography>
        {entry.description ? <Typography variant="caption">{entry.description}</Typography> : null}
        <Typography tone="secondary" variant="caption">
          {formatDateTime(entry.createdAt)}
        </Typography>
      </View>
      <View style={styles.amounts}>
        <MoneyText
          amount={entry.amount}
          currency={currency}
          direction={credit ? 'credit' : 'debit'}
          tone={credit ? 'positive' : 'negative'}
        />
        <Typography tone="secondary" variant="caption">
          {`Saldo ${formatMoney(entry.balanceAfter, currency)}`}
        </Typography>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    ...cardStyle,
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.sm,
    marginHorizontal: spacing.md,
    marginTop: spacing.sm,
  },
  badge: {
    alignItems: 'center',
    borderRadius: radii.pill,
    height: BADGE_SIZE,
    justifyContent: 'center',
    width: BADGE_SIZE,
  },
  badgeCredit: { backgroundColor: colors.positiveSoft },
  badgeDebit: { backgroundColor: colors.negativeSoft },
  text: { flex: 1, gap: 2 },
  amounts: { alignItems: 'flex-end', gap: 2 },
});
