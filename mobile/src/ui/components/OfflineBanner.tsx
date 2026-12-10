import { StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, spacing } from '../theme';
import { Button } from './Button';
import { Typography } from './Typography';

interface OfflineBannerProps {
  onRetry: () => void;
  /** A retry is in progress: the button shows it and ignores further taps. */
  retrying?: boolean;
}

/**
 * Says that the last attempt to reach the server failed, so what is on screen may be out of date.
 * It sits at the bottom, below the screen, so it never covers a title or a form field.
 */
export function OfflineBanner({ onRetry, retrying = false }: OfflineBannerProps) {
  const { bottom } = useSafeAreaInsets();
  return (
    <View style={[styles.banner, { paddingBottom: spacing.sm + bottom }]}>
      {/* Only the text is the alert: grouping the whole banner would hide the button. */}
      <View
        accessible
        accessibilityLiveRegion="polite"
        accessibilityRole="alert"
        style={styles.message}
      >
        <Typography tone="onBrand" variant="caption">
          Sin conexión con el servidor. Los datos mostrados pueden no estar al día.
        </Typography>
      </View>
      <Button
        loading={retrying}
        onPress={onRetry}
        size="compact"
        title="Reintentar"
        variant="ghostInverse"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  banner: {
    alignItems: 'center',
    backgroundColor: colors.brand,
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
  },
  message: { flex: 1 },
});
