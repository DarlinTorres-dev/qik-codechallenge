import { useQuery } from '@apollo/client/react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { errorMessage } from '../api/errors';
import { BALANCE_HISTORY_QUERY } from '../api/operations';
import { BalanceChart } from '../components/BalanceChart';
import { BalanceHistorySummary } from '../components/BalanceHistorySummary';
import { DailyBalanceRow } from '../components/DailyBalanceRow';
import { useConnectivity } from '../connectivity/ConnectivityContext';
import {
  DEFAULT_HISTORY_PERIOD,
  type DailyBalance,
  dailyBalances,
  deviceTimeZone,
  HISTORY_PERIODS,
  type HistoryPeriod,
  toCents,
} from '../domain/balance-history';
import { formatMoney } from '../domain/money';
import type { BalanceHistory } from '../domain/types';
import type { AppStackParamList } from '../navigation/types';
import {
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  SegmentedControl,
  StaleNotice,
  Typography,
} from '../ui/components';
import { colors, spacing } from '../ui/theme';

const PERIOD_OPTIONS = HISTORY_PERIODS.map((days) => ({
  value: String(days),
  label: `${days} días`,
}));

/** A history with no entries at all: every day closes at zero. Nothing to draw. */
function isUntouched(history: BalanceHistory): boolean {
  return history.points.every((point) => point.entryCount === 0 && toCents(point.balance) === 0n);
}

function chartDescription(history: BalanceHistory): string {
  const today = history.points[history.points.length - 1];
  const from = formatMoney(history.openingBalance, history.currency);
  const to = formatMoney(today?.balance ?? '0', history.currency);
  return `Evolución del saldo en ${history.points.length} días: de ${from} a ${to}`;
}

export function BalanceHistoryScreen({
  route,
}: NativeStackScreenProps<AppStackParamList, 'BalanceHistory'>) {
  const { accountId, accountName } = route.params;
  const { bottom } = useSafeAreaInsets();
  const [period, setPeriod] = useState<HistoryPeriod>(DEFAULT_HISTORY_PERIOD);
  // Asked once per visit: where a day ends is a property of the device, not of the screen's state.
  const timeZone = useMemo(() => deviceTimeZone(), []);

  // cache-and-network: coming back after a new transaction must not show yesterday's figures.
  const { data, error, refetch } = useQuery(BALANCE_HISTORY_QUERY, {
    variables: { accountId, days: period, timeZone },
    fetchPolicy: 'cache-and-network',
    notifyOnNetworkStatusChange: true,
  });
  const history = data?.balanceHistory;
  // When the connection is the problem, the app-wide banner already says so.
  const offline = useConnectivity().status === 'offline';

  // Newest day first: the list answers "what happened lately".
  const days: DailyBalance[] = useMemo(
    () => (history ? dailyBalances(history.openingBalance, history.points).reverse() : []),
    [history],
  );

  const failed = error !== undefined && history === undefined;
  const loading = !failed && history === undefined;

  const body = (
    <View style={styles.body}>
      <SegmentedControl
        label="Periodo"
        onChange={(value) => setPeriod(Number(value) as HistoryPeriod)}
        options={PERIOD_OPTIONS}
        value={String(period)}
      />
      {error && history && !offline ? <StaleNotice onRetry={() => void refetch()} /> : null}
      {failed ? (
        <ErrorState message={errorMessage(error)} onRetry={() => void refetch()} />
      ) : loading ? (
        <LoadingState label="Cargando evolución del saldo" />
      ) : history && isUntouched(history) ? (
        <EmptyState message="Esta cuenta aún no tiene movimientos." />
      ) : history ? (
        <>
          <Card>
            <Typography style={styles.chartTitle} variant="heading">
              Saldo al cierre de cada día
            </Typography>
            <BalanceChart accessibilityLabel={chartDescription(history)} points={history.points} />
          </Card>
          <Typography style={styles.listTitle} variant="heading">
            Cierre diario
          </Typography>
        </>
      ) : null}
    </View>
  );

  return (
    <FlatList
      contentContainerStyle={{ paddingBottom: spacing.lg + bottom }}
      data={history && !isUntouched(history) ? days : []}
      keyExtractor={(day) => day.point.date}
      ListHeaderComponent={
        <View>
          <BalanceHistorySummary
            accountName={accountName}
            history={history}
            placeholder={loading ? <LoadingState label="Cargando saldos" onBrand /> : null}
          />
          {body}
        </View>
      }
      renderItem={({ item }) =>
        history ? <DailyBalanceRow currency={history.currency} day={item} /> : null
      }
      style={styles.list}
    />
  );
}

const styles = StyleSheet.create({
  list: { backgroundColor: colors.background },
  body: { padding: spacing.md },
  chartTitle: { marginBottom: spacing.md },
  listTitle: { marginTop: spacing.lg },
});
