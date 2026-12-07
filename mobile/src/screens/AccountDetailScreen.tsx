import { useQuery } from '@apollo/client/react';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, StyleSheet, Text, View } from 'react-native';
import { errorMessage } from '../api/errors';
import { ACCOUNT_DETAIL_QUERY } from '../api/operations';
import { formatDateTime, parseDateRange } from '../domain/date-filter';
import { formatMoney } from '../domain/money';
import type { Currency, Transaction, TransactionFilter, TransactionType } from '../domain/types';
import { useTransactions } from '../hooks/useTransactions';
import type { AppStackParamList } from '../navigation/types';
import { Button, ErrorBanner, SegmentedControl, TextField } from '../ui/components';
import { colors, spacing } from '../ui/theme';

const TYPE_FILTERS = [
  { value: 'ALL', label: 'Todos' },
  { value: 'CREDIT', label: 'Créditos' },
  { value: 'DEBIT', label: 'Débitos' },
] as const;
type TypeFilter = (typeof TYPE_FILTERS)[number]['value'];

function TransactionRow({ entry, currency }: { entry: Transaction; currency: Currency }) {
  const credit = entry.type === 'CREDIT';
  return (
    <View accessible style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.rowTitle}>{credit ? 'Crédito' : 'Débito'}</Text>
        {entry.description ? <Text style={styles.rowNote}>{entry.description}</Text> : null}
        <Text style={styles.rowMeta}>{formatDateTime(entry.createdAt)}</Text>
      </View>
      <View style={styles.rowAmounts}>
        <Text style={[styles.rowAmount, credit ? styles.credit : styles.debit]}>
          {credit ? '+' : '−'} {formatMoney(entry.amount, currency)}
        </Text>
        <Text style={styles.rowMeta}>Saldo {formatMoney(entry.balanceAfter, currency)}</Text>
      </View>
    </View>
  );
}

export function AccountDetailScreen({
  navigation,
  route,
}: NativeStackScreenProps<AppStackParamList, 'AccountDetail'>) {
  const { accountId } = route.params;
  const detail = useQuery(ACCOUNT_DETAIL_QUERY, { variables: { id: accountId } });

  // Filters: what is being typed, and what is applied (only "Aplicar" changes the list).
  const [typeFilter, setTypeFilter] = useState<TypeFilter>('ALL');
  const [fromText, setFromText] = useState('');
  const [toText, setToText] = useState('');
  const [errors, setErrors] = useState<{ from?: string; to?: string }>({});
  const [applied, setApplied] = useState<TransactionFilter>({});
  const transactions = useTransactions(accountId, applied);

  // Coming back from "new transaction", show the new entry: reload from the first page.
  // The callback must be stable (it only reads the latest `reload` through a ref): otherwise
  // every filter change would look like a new focus and load the list twice.
  const firstFocus = useRef(true);
  const reloadRef = useRef(transactions.reload);
  useEffect(() => {
    reloadRef.current = transactions.reload;
  });
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false; // the hook already loaded on mount
        return;
      }
      reloadRef.current();
    }, []),
  );

  const apply = () => {
    const range = parseDateRange(fromText, toText);
    setErrors(range.errors);
    if (range.errors.from || range.errors.to) {
      return;
    }
    setApplied({
      type: typeFilter === 'ALL' ? undefined : (typeFilter as TransactionType),
      from: range.from,
      to: range.to,
    });
  };

  const clear = () => {
    setTypeFilter('ALL');
    setFromText('');
    setToText('');
    setErrors({});
    setApplied({});
  };

  const account = detail.data?.account;
  const summary = detail.data?.balanceSummary;
  const currency = account?.currency ?? 'DOP';
  const filtering =
    applied.type !== undefined || applied.from !== undefined || applied.to !== undefined;

  const header = (
    <View>
      {detail.error && !account ? (
        <View>
          <ErrorBanner message={errorMessage(detail.error)} />
          <Button onPress={() => void detail.refetch()} title="Reintentar" />
        </View>
      ) : account && summary ? (
        <View style={styles.card}>
          <Text style={styles.accountName}>{account.name}</Text>
          <Text style={styles.rowMeta}>
            {account.type === 'SAVINGS' ? 'Ahorros' : 'Corriente'} · {account.accountNumber}
          </Text>
          <Text style={styles.balanceLabel}>Saldo actual</Text>
          <Text style={styles.balance}>{formatMoney(summary.balance, summary.currency)}</Text>
          <View style={styles.totals}>
            <View>
              <Text style={styles.rowMeta}>Total acreditado</Text>
              <Text style={[styles.total, styles.credit]}>
                {formatMoney(summary.totalCredits, summary.currency)}
              </Text>
            </View>
            <View>
              <Text style={styles.rowMeta}>Total debitado</Text>
              <Text style={[styles.total, styles.debit]}>
                {formatMoney(summary.totalDebits, summary.currency)}
              </Text>
            </View>
            <View>
              <Text style={styles.rowMeta}>Movimientos</Text>
              <Text style={styles.total}>{summary.transactionCount}</Text>
            </View>
          </View>
          <Button
            onPress={() =>
              navigation.navigate('NewTransaction', {
                accountId,
                accountName: account.name,
                currency: account.currency,
              })
            }
            title="Nueva transacción"
          />
        </View>
      ) : (
        <ActivityIndicator accessibilityLabel="Cargando cuenta" color={colors.primary} />
      )}

      <Text style={styles.sectionTitle}>Movimientos</Text>
      <SegmentedControl
        label="Tipo"
        onChange={setTypeFilter}
        options={TYPE_FILTERS}
        value={typeFilter}
      />
      <View style={styles.dates}>
        <View style={styles.dateField}>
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
        <View style={styles.dateField}>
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
      <View style={styles.filterButtons}>
        <View style={styles.flex}>
          <Button onPress={apply} title="Aplicar filtros" />
        </View>
        <View style={styles.flex}>
          <Button onPress={clear} title="Limpiar" variant="link" />
        </View>
      </View>
      {transactions.status !== 'error' || transactions.items.length > 0 ? (
        <Text style={styles.rowMeta}>
          {transactions.totalCount} {transactions.totalCount === 1 ? 'movimiento' : 'movimientos'}
          {filtering ? ' con estos filtros' : ''}
        </Text>
      ) : null}
    </View>
  );

  const footer = (
    <View style={styles.footer}>
      {transactions.status === 'loading' || transactions.status === 'loadingMore' ? (
        <ActivityIndicator accessibilityLabel="Cargando movimientos" color={colors.primary} />
      ) : transactions.status === 'error' ? (
        <View>
          <ErrorBanner message="No se pudieron cargar los movimientos." />
          <Button
            onPress={transactions.failedLoadingMore ? transactions.loadMore : transactions.reload}
            title="Reintentar"
          />
        </View>
      ) : transactions.hasNextPage ? (
        <Button onPress={transactions.loadMore} title="Cargar más" variant="link" />
      ) : null}
    </View>
  );

  return (
    <FlatList
      contentContainerStyle={styles.content}
      data={transactions.items}
      keyExtractor={(entry) => entry.id}
      ListEmptyComponent={
        transactions.status === 'idle' ? (
          <Text style={styles.empty}>
            {filtering
              ? 'No hay movimientos con estos filtros.'
              : 'Esta cuenta aún no tiene movimientos.'}
          </Text>
        ) : undefined
      }
      ListFooterComponent={footer}
      ListHeaderComponent={header}
      renderItem={({ item }) => <TransactionRow currency={currency} entry={item} />}
      style={styles.list}
    />
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: colors.background },
  content: { padding: spacing.md },
  flex: { flex: 1 },
  card: {
    backgroundColor: colors.surface,
    borderRadius: 8,
    marginBottom: spacing.md,
    padding: spacing.md,
  },
  accountName: { color: colors.text, fontSize: 20, fontWeight: '700' },
  balanceLabel: { color: colors.muted, fontSize: 13, marginTop: spacing.md },
  balance: { color: colors.text, fontSize: 30, fontWeight: '700', marginBottom: spacing.md },
  totals: { flexDirection: 'row', justifyContent: 'space-between', marginBottom: spacing.md },
  total: { color: colors.text, fontSize: 15, fontWeight: '700', marginTop: spacing.xs },
  sectionTitle: {
    color: colors.text,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: spacing.sm,
    marginTop: spacing.sm,
  },
  dates: { flexDirection: 'row', gap: spacing.sm },
  dateField: { flex: 1 },
  filterButtons: { alignItems: 'center', flexDirection: 'row', marginBottom: spacing.sm },
  row: {
    backgroundColor: colors.surface,
    borderRadius: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: spacing.sm,
    padding: spacing.md,
  },
  rowText: { flexShrink: 1, paddingRight: spacing.sm },
  rowAmounts: { alignItems: 'flex-end' },
  rowTitle: { color: colors.text, fontSize: 15, fontWeight: '600' },
  rowNote: { color: colors.text, fontSize: 14, marginTop: spacing.xs },
  rowMeta: { color: colors.muted, fontSize: 12, marginTop: spacing.xs },
  rowAmount: { fontSize: 16, fontWeight: '700' },
  credit: { color: '#1B7F3B' },
  debit: { color: colors.danger },
  empty: { color: colors.muted, marginTop: spacing.lg, textAlign: 'center' },
  footer: { marginTop: spacing.md, minHeight: 24 },
});
