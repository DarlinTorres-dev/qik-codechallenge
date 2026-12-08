import { Text, type TextProps } from 'react-native';
import { type ColorName, colors, typography, type TypographyVariant } from '../theme';

/** The text colours a screen can ask for, by meaning rather than by hex value. */
const TONES = {
  default: 'text',
  secondary: 'textSecondary',
  muted: 'textMuted',
  accent: 'accent',
  positive: 'positive',
  negative: 'negative',
  onBrand: 'onBrand',
  onBrandMuted: 'onBrandMuted',
  positiveOnBrand: 'positiveOnBrand',
  negativeOnBrand: 'negativeOnBrand',
} as const satisfies Record<string, ColorName>;

export type Tone = keyof typeof TONES;

export interface TypographyProps extends TextProps {
  variant?: TypographyVariant;
  tone?: Tone;
}

export function Typography({
  variant = 'body',
  tone = 'default',
  style,
  ...text
}: TypographyProps) {
  return <Text style={[typography[variant], { color: colors[TONES[tone]] }, style]} {...text} />;
}
