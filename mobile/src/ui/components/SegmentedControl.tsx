import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radii, shadows, spacing } from '../theme';
import { Typography } from './Typography';

interface SegmentedControlProps<T extends string> {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}

export function SegmentedControl<T extends string>({
  label,
  options,
  value,
  onChange,
}: SegmentedControlProps<T>) {
  return (
    <View style={styles.field}>
      <Typography style={styles.label} tone="secondary" variant="label">
        {label}
      </Typography>
      <View accessibilityLabel={label} accessibilityRole="radiogroup" style={styles.track}>
        {options.map((option) => {
          const selected = option.value === value;
          return (
            <Pressable
              key={option.value}
              accessibilityLabel={option.label}
              accessibilityRole="radio"
              accessibilityState={{ selected }}
              onPress={() => onChange(option.value)}
              style={[styles.segment, selected ? styles.selected : null]}
            >
              <Typography
                numberOfLines={1}
                tone={selected ? 'default' : 'secondary'}
                variant={selected ? 'bodyStrong' : 'body'}
              >
                {option.label}
              </Typography>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  field: { marginBottom: spacing.md },
  label: { marginBottom: spacing.xs },
  track: {
    backgroundColor: colors.track,
    borderRadius: radii.md,
    flexDirection: 'row',
    padding: 3,
  },
  segment: {
    alignItems: 'center',
    borderRadius: radii.md - 3,
    flex: 1,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.sm,
  },
  selected: { backgroundColor: colors.surface, ...shadows.card },
});
