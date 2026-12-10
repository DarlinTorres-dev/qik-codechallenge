import { StyleSheet, View } from 'react-native';
import { barHeights, formatDay } from '../domain/balance-history';
import type { BalancePoint } from '../domain/types';
import { Typography } from '../ui/components';
import { colors, radii, spacing } from '../ui/theme';

const CHART_HEIGHT = 120;
/** A zero balance is drawn as a thin tick on the baseline, so the day is still visible. */
const ZERO_TICK = 2;

interface BalanceChartProps {
  points: readonly BalancePoint[];
  /** Said by screen readers in place of the bars: the exact figures are in the list below. */
  accessibilityLabel: string;
}

/**
 * One bar per day, scaled from zero to the highest balance of the period. Drawn with plain Views:
 * the chart is decoration over exact numbers that are always shown as text, so it needs no
 * charting library. Today (the last bar) is highlighted.
 */
export function BalanceChart({ points, accessibilityLabel }: BalanceChartProps) {
  const heights = barHeights(points);
  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last) {
    return null;
  }
  return (
    <View accessibilityLabel={accessibilityLabel} accessibilityRole="image" accessible>
      <View style={styles.bars}>
        {points.map((point, index) => {
          const height = heights[index] ?? 0;
          return (
            <View
              key={point.date}
              style={[
                styles.bar,
                height === 0 ? styles.zero : { height: `${height}%` },
                point === last ? styles.today : null,
              ]}
              testID="balance-bar"
            />
          );
        })}
      </View>
      <View style={styles.axis}>
        <Typography tone="secondary" variant="caption">
          {formatDay(first.date)}
        </Typography>
        <Typography tone="secondary" variant="caption">
          {formatDay(last.date)}
        </Typography>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  bars: {
    alignItems: 'flex-end',
    borderBottomColor: colors.borderStrong,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: 1,
    height: CHART_HEIGHT,
  },
  bar: {
    backgroundColor: colors.brandPressed,
    borderTopLeftRadius: radii.sm / 2,
    borderTopRightRadius: radii.sm / 2,
    flex: 1,
    opacity: 0.55,
  },
  zero: { backgroundColor: colors.borderStrong, height: ZERO_TICK, opacity: 1 },
  today: { backgroundColor: colors.accent, opacity: 1 },
  axis: { flexDirection: 'row', justifyContent: 'space-between', marginTop: spacing.xs },
});
