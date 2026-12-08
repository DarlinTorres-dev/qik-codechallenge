import type { ReactNode } from 'react';
import { StyleSheet, View, type ViewStyle } from 'react-native';
import { colors, radii, shadows, spacing } from '../theme';

interface CardProps {
  children: ReactNode;
  style?: ViewStyle;
}

/** A white, softly raised container: the one surface used for lists and grouped content. */
export function Card({ children, style }: CardProps) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export const cardStyle = {
  backgroundColor: colors.surface,
  borderColor: colors.border,
  borderRadius: radii.lg,
  borderWidth: StyleSheet.hairlineWidth,
  padding: spacing.md,
  ...shadows.card,
} as const satisfies ViewStyle;

const styles = StyleSheet.create({ card: cardStyle });
