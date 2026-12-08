import { StyleSheet, View } from 'react-native';
import { colors, radii } from '../ui/theme';
import { Typography } from '../ui/components';

const SIZE = 48;

/** The app's emblem: decorative, so it is hidden from screen readers. */
export function BrandMark() {
  return (
    <View aria-hidden style={styles.mark}>
      <Typography style={styles.letter} tone="onBrand">
        q
      </Typography>
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    alignItems: 'center',
    backgroundColor: colors.onBrandSubtle,
    borderRadius: radii.md,
    height: SIZE,
    justifyContent: 'center',
    width: SIZE,
  },
  letter: { fontSize: 28, fontWeight: '800', lineHeight: 34 },
});
