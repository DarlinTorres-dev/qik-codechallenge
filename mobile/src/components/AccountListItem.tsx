import { Pressable, StyleSheet, View } from 'react-native';
import { accountSubtitle } from '../domain/labels';
import type { Account } from '../domain/types';
import { cardStyle, MoneyText, Typography } from '../ui/components';
import { colors, spacing } from '../ui/theme';

interface AccountListItemProps {
  account: Account;
  onPress: () => void;
}

export function AccountListItem({ account, onPress }: AccountListItemProps) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}
    >
      <View style={styles.text}>
        <Typography numberOfLines={1} variant="bodyStrong">
          {account.name}
        </Typography>
        <Typography tone="secondary" variant="caption">
          {accountSubtitle(account)}
        </Typography>
      </View>
      <MoneyText amount={account.balance} currency={account.currency} />
      <Typography aria-hidden style={styles.chevron} tone="muted">
        ›
      </Typography>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { ...cardStyle, alignItems: 'center', flexDirection: 'row', gap: spacing.sm },
  pressed: { backgroundColor: colors.brandSoft },
  text: { flex: 1, gap: 2 },
  chevron: { fontSize: 22, lineHeight: 24 },
});
