import { useQuery } from '@apollo/client/react';
import { useFocusEffect } from '@react-navigation/native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useCallback, useEffect, useRef, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '../api/errors';
import { ACCOUNT_DETAIL_QUERY } from '../api/operations';
import { AccountHero } from '../components/AccountHero';
import { TransactionFilters } from '../components/TransactionFilters';
import { TransactionListItem } from '../components/TransactionListItem';
import { useConnectivity, useOnRecovery } from '../connectivity/ConnectivityContext';
import { isFiltering } from '../domain/date-filter';
import type { TransactionFilter } from '../domain/types';
import { useTransactions } from '../hooks/useTransactions';
import type { AppStackParamList } from '../navigation/types';
import {
  Button,
  EmptyState,
  ErrorState,
  LoadingState,
  StaleNotice,
  Typography,
} from '../ui/components';
import { colors, spacing } from '../ui/theme';

export function AccountDetailScreen({
  navigation,
  route,
}: NativeStackScreenProps<AppStackParamList, 'AccountDetail'>) {
  const { accountId } = route.params;
  const { bottom } = useSafeAreaInsets();
  const detail = useQuery(ACCOUNT_DETAIL_QUERY, { variables: { id: accountId } });

  const [applied, setApplied] = useState<TransactionFilter>({});
  const transactions = useTransactions(accountId, applied);
  // "Reintentar" (or coming back online) reloads the movements too: they are not an Apollo query.
  useOnRecovery(transactions.reload);
  // When the connection is the problem, the app-wide banner already says so.
  const offline = useConnectivity().status === 'offline';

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

  const account = detail.data?.account;
  const summary = detail.data?.balanceSummary;
  // Money is only shown once the account says what currency it is in: guessing one would label
  // the movements of a USD account as pesos.
  const currency = account?.currency;
  const filtering = isFiltering(applied);
  // Figures are still on screen, but the last refresh of them failed.
  const stale =
    !offline &&
    ((detail.error !== undefined && account !== undefined) ||
      (transactions.status === 'error' &&
        !transactions.failedLoadingMore &&
        transactions.items.length > 0));

  const header = (
    <View>
      {detail.error && !account ? (
        <View style={styles.padded}>
          <ErrorState message={errorMessage(detail.error)} onRetry={() => void detail.refetch()} />
        </View>
      ) : account && summary ? (
        <AccountHero
          account={account}
          onNewTransaction={() =>
            navigation.navigate('NewTransaction', {
              accountId,
              accountName: account.name,
              currency: account.currency,
            })
          }
          onShowHistory={() =>
            navigation.navigate('BalanceHistory', { accountId, accountName: account.name })
          }
          summary={summary}
        />
      ) : (
        <LoadingState label="Cargando cuenta" />
      )}

      {stale ? (
        <View style={styles.padded}>
          <StaleNotice
            onRetry={() => {
              void detail.refetch();
              transactions.reload();
            }}
          />
        </View>
      ) : null}
      <TransactionFilters applied={applied} onApply={setApplied} title="Movimientos" />
      {currency && (transactions.status !== 'error' || transactions.items.length > 0) ? (
        <Typography style={styles.count} tone="secondary" variant="caption">
          {`${transactions.totalCount} ${transactions.totalCount === 1 ? 'movimiento' : 'movimientos'}${
            filtering ? ' con estos filtros' : ''
          }`}
        </Typography>
      ) : null}
    </View>
  );

  const footer = (
    <View style={styles.footer}>
      {transactions.status === 'loading' || transactions.status === 'loadingMore' ? (
        <LoadingState label="Cargando movimientos" />
      ) : transactions.status === 'error' ? (
        <ErrorState
          message="No se pudieron cargar los movimientos."
          onRetry={transactions.failedLoadingMore ? transactions.loadMore : transactions.reload}
        />
      ) : transactions.hasNextPage ? (
        <Button onPress={transactions.loadMore} title="Cargar más" variant="ghost" />
      ) : null}
    </View>
  );

  return (
    <FlatList
      contentContainerStyle={{ paddingBottom: spacing.lg + bottom }}
      data={currency ? transactions.items : []}
      keyExtractor={(entry) => entry.id}
      ListEmptyComponent={
        currency && transactions.status === 'idle' ? (
          <EmptyState
            message={
              filtering
                ? 'No hay movimientos con estos filtros.'
                : 'Esta cuenta aún no tiene movimientos.'
            }
          />
        ) : undefined
      }
      ListFooterComponent={currency ? footer : undefined}
      ListHeaderComponent={header}
      renderItem={({ item }) =>
        currency ? <TransactionListItem currency={currency} entry={item} /> : null
      }
      style={styles.list}
    />
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: colors.background },
  padded: { padding: spacing.md },
  count: { paddingHorizontal: spacing.md },
  footer: { padding: spacing.md },
});
