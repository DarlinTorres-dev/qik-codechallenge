import { ActivityIndicator, Pressable, StyleSheet, type ViewStyle } from 'react-native';
import { colors, radii, spacing, touchTarget } from '../theme';
import { Typography, type Tone } from './Typography';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'inverse' | 'ghostInverse';

interface VariantStyle {
  container: ViewStyle;
  pressed: ViewStyle;
  tone: Tone;
  spinner: string;
}

const VARIANTS: Record<ButtonVariant, VariantStyle> = {
  primary: {
    container: { backgroundColor: colors.brand },
    pressed: { backgroundColor: colors.brandPressed },
    tone: 'onBrand',
    spinner: colors.onBrand,
  },
  secondary: {
    container: {
      backgroundColor: colors.surface,
      borderColor: colors.borderStrong,
      borderWidth: 1,
    },
    pressed: { backgroundColor: colors.brandSoft },
    tone: 'default',
    spinner: colors.brand,
  },
  ghost: {
    container: { backgroundColor: 'transparent' },
    pressed: { backgroundColor: colors.brandSoft },
    tone: 'accent',
    spinner: colors.accent,
  },
  inverse: {
    container: { backgroundColor: colors.surface },
    pressed: { backgroundColor: colors.brandSoft },
    tone: 'default',
    spinner: colors.brand,
  },
  ghostInverse: {
    container: { backgroundColor: colors.onBrandSubtle },
    pressed: { backgroundColor: colors.onBrandSubtlePressed },
    tone: 'onBrand',
    spinner: colors.onBrand,
  },
};

interface ButtonProps {
  title: string;
  onPress: () => void;
  loading?: boolean;
  disabled?: boolean;
  variant?: ButtonVariant;
  /** `compact` is for secondary actions that sit inside a header or a row. */
  size?: 'regular' | 'compact';
}

export function Button({
  title,
  onPress,
  loading = false,
  disabled = false,
  variant = 'primary',
  size = 'regular',
}: ButtonProps) {
  const inactive = disabled || loading;
  const look = VARIANTS[variant];
  return (
    <Pressable
      accessibilityLabel={title}
      accessibilityRole="button"
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        size === 'compact' ? styles.compact : null,
        look.container,
        pressed ? look.pressed : null,
        inactive ? styles.inactive : null,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={look.spinner} />
      ) : (
        <Typography tone={look.tone} variant={size === 'compact' ? 'label' : 'bodyStrong'}>
          {title}
        </Typography>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    alignItems: 'center',
    borderRadius: radii.md,
    justifyContent: 'center',
    minHeight: touchTarget,
    paddingHorizontal: spacing.md,
  },
  compact: { minHeight: 36, paddingHorizontal: spacing.md, borderRadius: radii.pill },
  inactive: { opacity: 0.5 },
});
