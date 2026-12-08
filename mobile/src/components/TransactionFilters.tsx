import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { isFiltering, parseDateRange } from '../domain/date-filter';
import type { TransactionFilter } from '../domain/types';
import { Button, Card, SegmentedControl, TextField, Typography } from '../ui/components';
import { colors, radii, spacing } from '../ui/theme';

const TYPE_FILTERS = [
  { value: 'ALL', label: 'Todos' },
  { value: 'CREDIT', label: 'Créditos' },
  { value: 'DEBIT', label: 'Débitos' },
] as const;
type TypeFilter = (typeof TYPE_FILTERS)[number]['value'];

interface TransactionFiltersProps {
  /** Heading shown on the left of the toggle. */
  title: string;
  /** The filter currently applied to the list: used to flag that the list is filtered. */
  applied: TransactionFilter;
  onApply: (filter: TransactionFilter) => void;
}

/**
 * A collapsible filter form. What is typed here is a draft: only "Aplicar filtros" changes the
 * list (and only when the dates are valid), so a half-typed date never triggers a query.
 */
export function TransactionFilters({ title, applied, onApply }: TransactionFiltersProps) {
  const [expanded, setExpanded] = useState(false);
  const [type, setType] = useState<TypeFilter>('ALL');
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const [errors, setErrors] = useState<{ from?: string; to?: string }>({});

  const filtering = isFiltering(applied);

  const apply = () => {
    const range = parseDateRange(fromText, toText);
    setErrors(range.errors);
    if (range.errors.from || range.errors.to) {
      return;
    }
    onApply({
      type: type === 'ALL' ? undefined : type,
      from: range.from,
      to: range.to,
    });
  };

  const clear = () => {
    setType('ALL');
    setFromText('');
    setToText('');
    setErrors({});
    onApply({});
  };

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Typography variant="heading">{title}</Typography>
        <Pressable
          accessibilityLabel="Filtros"
          accessibilityRole="button"
          accessibilityState={{ expanded }}
          accessibilityValue={filtering ? { text: 'activos' } : undefined}
          onPress={() => setExpanded((open) => !open)}
          style={({ pressed }) => [styles.toggle, pressed ? styles.togglePressed : null]}
        >
          {filtering ? <View aria-hidden style={styles.activeDot} /> : null}
          <Typography tone="accent" variant="label">
            {expanded ? 'Filtros ▴' : 'Filtros ▾'}
          </Typography>
        </Pressable>
      </View>

      {expanded ? (
        <Card style={styles.panel}>
          <SegmentedControl label="Tipo" onChange={setType} options={TYPE_FILTERS} value={type} />
          <View style={styles.dates}>
            <View style={styles.date}>
              <TextField
                autoCorrect={false}
                error={errors.from}
                keyboardType="numbers-and-punctuation"
                label="Desde"
                maxLength={10}
                onChangeText={setFromText}
                placeholder="AAAA-MM-DD"
                value={fromText}
              />
            </View>
            <View style={styles.date}>
              <TextField
                autoCorrect={false}
                error={errors.to}
                keyboardType="numbers-and-punctuation"
                label="Hasta"
                maxLength={10}
                onChangeText={setToText}
                placeholder="AAAA-MM-DD"
                value={toText}
              />
            </View>
          </View>
          <View style={styles.actions}>
            <View style={styles.action}>
              <Button onPress={clear} title="Limpiar" variant="secondary" />
            </View>
            <View style={styles.action}>
              <Button onPress={apply} title="Aplicar filtros" />
            </View>
          </View>
        </Card>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { paddingHorizontal: spacing.md },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
    marginTop: spacing.lg,
  },
  toggle: {
    alignItems: 'center',
    borderRadius: radii.pill,
    flexDirection: 'row',
    gap: spacing.xs,
    minHeight: 36,
    paddingHorizontal: spacing.md,
  },
  togglePressed: { backgroundColor: colors.brandSoft },
  activeDot: {
    backgroundColor: colors.accent,
    borderRadius: radii.pill,
    height: 8,
    width: 8,
  },
  panel: { marginBottom: spacing.sm },
  dates: { flexDirection: 'row', gap: spacing.sm },
  date: { flex: 1 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  action: { flex: 1 },
});
