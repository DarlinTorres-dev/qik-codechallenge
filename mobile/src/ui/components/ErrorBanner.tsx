import { StyleSheet, View } from 'react-native';
import { colors, radii, spacing } from '../theme';
import { Button } from './Button';
import { Typography } from './Typography';

export function ErrorBanner({ message }: { message: string }) {
  return (
    <View accessible accessibilityRole="alert" style={styles.banner}>
      <Typography tone="negative" variant="caption">
        {message}
      </Typography>
    </View>
  );
}

/** A failed load: what happened, and a way to try again. */
export function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <View>
      <ErrorBanner message={message} />
      <Button onPress={onRetry} title="Reintentar" variant="secondary" />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    backgroundColor: colors.negativeSoft,
    borderColor: colors.negativeBorder,
    borderRadius: radii.md,
    borderWidth: 1,
    marginBottom: spacing.md,
    padding: spacing.md,
  },
});
