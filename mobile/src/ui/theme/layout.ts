import type { ViewStyle } from 'react-native';
import { colors } from './colors';

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32, xxl: 48 } as const;

export const radii = { sm: 8, md: 12, lg: 16, xl: 28, pill: 999 } as const;

/** The smallest comfortable touch target (Material and Apple guidelines agree on ~44–48 dp). */
export const touchTarget = 48;

/** Soft, low elevation: enough to lift a card off the background without looking heavy. */
export const shadows = {
  card: {
    elevation: 2,
    shadowColor: colors.shadow,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
  },
} as const satisfies Record<string, ViewStyle>;
