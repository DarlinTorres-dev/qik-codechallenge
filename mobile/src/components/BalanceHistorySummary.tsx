import type { ReactNode } from 'react';
import { StyleSheet, View } from 'react-native';
import { changeBetween } from '../domain/balance-history';
import type { BalanceHistory } from '../domain/types';
import { MoneyText, Typography } from '../ui/components';
import { colors, radii, spacing } from '../ui/theme';

interface BalanceHistorySummaryProps {
  accountName: string;
  /** Present once the history has loaded; until then only the header is shown. */
  history?: BalanceHistory;
  /** What to show in place of the figures while they load. */
  placeholder?: ReactNode;
}

/** The headline of the history: where the balance is now, where it started and how far it moved. */
export function BalanceHistorySummary({
  accountName,
  history,
  placeholder,
}: BalanceHistorySummaryProps) {
  const today = history?.points[history.points.length - 1];
  return (
    <View style={styles.hero}>
      <Typography tone="onBrand" variant="title">
        {accountName}
      </Typography>
      <Typography tone="onBrandMuted" variant="caption">
        Evolución del saldo
      </Typography>

      {history && today ? (
        <>
          <Typography style={styles.label} tone="onBrandMuted" variant="label">
            Saldo actual
          </Typography>
          <MoneyText
            adjustsFontSizeToFit
            amount={today.balance}
            currency={history.currency}
            numberOfLines={1}
            tone="onBrand"
            variant="amountLarge"
          />
          <View style={styles.stats}>
            <View style={styles.stat}>
              <Typography tone="onBrandMuted" variant="caption">
                Saldo inicial
              </Typography>
              <MoneyText
                adjustsFontSizeToFit
                amount={history.openingBalance}
                currency={history.currency}
                numberOfLines={1}
                tone="onBrand"
              />
            </View>
            <ChangeStat history={history} todayBalance={today.balance} />
          </View>
        </>
      ) : (
        placeholder
      )}
    </View>
  );
}

function ChangeStat({ history, todayBalance }: { history: BalanceHistory; todayBalance: string }) {
  const change = changeBetween(history.openingBalance, todayBalance);
  return (
    <View style={styles.stat}>
      <Typography tone="onBrandMuted" variant="caption">
        Variación
      </Typography>
      <MoneyText
        adjustsFontSizeToFit
        amount={change.amount}
        currency={history.currency}
        direction={change.direction ?? undefined}
        numberOfLines={1}
        tone={
          change.direction === 'credit'
            ? 'positiveOnBrand'
            : change.direction === 'debit'
              ? 'negativeOnBrand'
              : 'onBrand'
        }
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hero: {
    backgroundColor: colors.brand,
    borderBottomLeftRadius: radii.xl,
    borderBottomRightRadius: radii.xl,
    paddingBottom: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  label: { marginTop: spacing.lg },
  stats: {
    backgroundColor: colors.onBrandSubtle,
    borderRadius: radii.lg,
    flexDirection: 'row',
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.md,
  },
  stat: { flex: 1, gap: 2 },
});
