import { StyleSheet, View } from 'react-native';
import { accountSubtitle } from '../domain/labels';
import type { Account, BalanceSummary } from '../domain/types';
import { Button, MoneyText, Typography } from '../ui/components';
import { colors, radii, spacing } from '../ui/theme';

interface AccountHeroProps {
  account: Account;
  summary: BalanceSummary;
  onNewTransaction: () => void;
  onShowHistory: () => void;
}

/** The account's headline: balance first, then what has moved in and out. */
export function AccountHero({
  account,
  summary,
  onNewTransaction,
  onShowHistory,
}: AccountHeroProps) {
  const { currency } = summary;
  return (
    <View style={styles.hero}>
      <Typography tone="onBrand" variant="title">
        {account.name}
      </Typography>
      <Typography tone="onBrandMuted" variant="caption">
        {accountSubtitle(account)}
      </Typography>

      <Typography style={styles.balanceLabel} tone="onBrandMuted" variant="label">
        Saldo actual
      </Typography>
      <MoneyText
        adjustsFontSizeToFit
        amount={summary.balance}
        currency={currency}
        numberOfLines={1}
        tone="onBrand"
        variant="amountLarge"
      />

      <View style={styles.stats}>
        <View style={styles.stat}>
          <Typography tone="onBrandMuted" variant="caption">
            Total acreditado
          </Typography>
          <MoneyText
            adjustsFontSizeToFit
            amount={summary.totalCredits}
            currency={currency}
            numberOfLines={1}
            tone="positiveOnBrand"
          />
        </View>
        <View style={styles.stat}>
          <Typography tone="onBrandMuted" variant="caption">
            Total debitado
          </Typography>
          <MoneyText
            adjustsFontSizeToFit
            amount={summary.totalDebits}
            currency={currency}
            numberOfLines={1}
            tone="negativeOnBrand"
          />
        </View>
        <View style={styles.stat}>
          <Typography tone="onBrandMuted" variant="caption">
            Movimientos
          </Typography>
          <Typography tone="onBrand" variant="amount">
            {summary.transactionCount}
          </Typography>
        </View>
      </View>

      <View style={styles.actions}>
        <Button onPress={onNewTransaction} title="Nueva transacción" variant="inverse" />
        <Button onPress={onShowHistory} title="Ver evolución del saldo" variant="ghostInverse" />
      </View>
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
  balanceLabel: { marginTop: spacing.lg },
  stats: {
    backgroundColor: colors.onBrandSubtle,
    borderRadius: radii.lg,
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.lg,
    marginTop: spacing.md,
    padding: spacing.md,
  },
  stat: { flex: 1, gap: 2 },
  actions: { gap: spacing.sm },
});
