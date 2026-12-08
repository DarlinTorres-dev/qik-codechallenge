import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { colors, spacing } from '../theme';
import { Typography } from './Typography';

/** A spinner with an accessible name; `onBrand` is for the navy backgrounds. */
export function LoadingState({ label, onBrand = false }: { label: string; onBrand?: boolean }) {
  return (
    <View style={styles.center}>
      <ActivityIndicator
        accessibilityLabel={label}
        color={onBrand ? colors.onBrand : colors.brand}
      />
    </View>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <View style={styles.center}>
      <Typography style={styles.message} tone="secondary">
        {message}
      </Typography>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: 'center', justifyContent: 'center', padding: spacing.lg },
  message: { textAlign: 'center' },
});
