import { Pressable, StyleSheet, View } from 'react-native';
import { accountSubtitle } from '../domain/labels';
import type { Account } from '../domain/types';
import { cardStyle, MoneyText, Typography } from '../ui/components';
import { colors, spacing } from '../ui/theme';

interface AccountListItemProps {
  account: Account;
  onPress: () => void;
}

/**
 * The balance sits on its own line and spans the whole card. It must never be a shrink-to-fit
 * box squeezed between siblings in a row: on Android the native text view re-lays the text out
 * at draw time, and if it needs even a fraction of a pixel more than Yoga measured it wraps at
 * the space, pushing the figures onto a second line that the one-line box clips away
 * ("US$" visible, "100.00" gone). A full-width box leaves room to spare whatever the font.
 */
export function AccountListItem({ account, onPress }: AccountListItemProps) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed ? styles.pressed : null]}
    >
      <View style={styles.header}>
        <View style={styles.text}>
          <Typography numberOfLines={1} variant="bodyStrong">
            {account.name}
          </Typography>
          <Typography tone="secondary" variant="caption">
            {accountSubtitle(account)}
          </Typography>
        </View>
        <Typography aria-hidden style={styles.chevron} tone="muted">
          ›
        </Typography>
      </View>
      <MoneyText amount={account.balance} currency={account.currency} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { ...cardStyle, gap: spacing.sm },
  pressed: { backgroundColor: colors.brandSoft },
  header: { alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  text: { flex: 1, gap: 2 },
  chevron: { fontSize: 22, lineHeight: 24 },
});
