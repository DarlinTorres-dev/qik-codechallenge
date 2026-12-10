import { StyleSheet, View } from 'react-native';
import { colors, radii, spacing } from '../theme';
import { Button } from './Button';
import { Typography } from './Typography';

/**
 * Shown above data that is still on screen after a refresh failed: the figures are the last ones
 * received, so they may be out of date. Offers to try again.
 */
export function StaleNotice({ onRetry }: { onRetry: () => void }) {
  return (
    <View style={styles.notice}>
      {/* Only the text is the alert: grouping the whole box would hide the button from screen readers. */}
      <View accessible accessibilityRole="alert">
        <Typography variant="caption">
          No se pudo actualizar. Los datos mostrados pueden no estar al día.
        </Typography>
      </View>
      <Button onPress={onRetry} size="compact" title="Reintentar" variant="secondary" />
    </View>
  );
}

const styles = StyleSheet.create({
  notice: {
    alignItems: 'flex-start',
    backgroundColor: colors.brandSoft,
    borderColor: colors.borderStrong,
    borderRadius: radii.md,
    borderWidth: 1,
    gap: spacing.sm,
    marginBottom: spacing.md,
    padding: spacing.md,
  },
});
