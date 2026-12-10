import { Image, StyleSheet, View } from 'react-native';
import { colors } from '../ui/theme';

interface BrandMarkProps {
  /** The side of the white tile, in dp. */
  size?: number;
}

/**
 * The Qik logo on a white tile. The logo is designed for a white background (its darkest blue would
 * sink into the navy masthead), so it always travels on this tile.
 *
 * Decorative: the screen's title already says "Qik Banco Digital".
 */
export function BrandMark({ size = 64 }: BrandMarkProps) {
  const logo = size * 0.66;
  return (
    <View style={[styles.tile, { borderRadius: size / 4, height: size, width: size }]}>
      <Image
        accessibilityIgnoresInvertColors
        source={require('../../assets/logo.png')}
        style={{ height: logo, width: logo }}
        testID="brand-logo"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  tile: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
  },
});
