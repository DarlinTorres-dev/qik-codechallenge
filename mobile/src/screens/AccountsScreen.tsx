import { useQuery } from '@apollo/client/react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { ACCOUNTS_QUERY } from '../api/operations';
import { useAuth } from '../auth/AuthContext';
import { formatMoney } from '../domain/money';
import type { Account } from '../domain/types';
import type { AppStackParamList } from '../navigation/types';
import { Button, ErrorBanner } from '../ui/components';
import { colors, spacing } from '../ui/theme';

const TYPE_LABEL = { SAVINGS: 'Ahorros', CHECKING: 'Corriente' } as const;

function AccountRow({ account, onPress }: { account: Account; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={styles.row}>
      <View style={styles.rowText}>
        <Text style={styles.name}>{account.name}</Text>
        <Text style={styles.meta}>
          {TYPE_LABEL[account.type]} · {account.accountNumber}
        </Text>
      </View>
      <Text style={styles.balance}>{formatMoney(account.balance, account.currency)}</Text>
    </Pressable>
  );
}

/** First authenticated screen: proves the whole chain (token → GraphQL → data). */
export function AccountsScreen({
  navigation,
}: NativeStackScreenProps<AppStackParamList, 'Accounts'>) {
  const { session, signOut } = useAuth();
  const { data, loading, error, refetch } = useQuery(ACCOUNTS_QUERY, {
    notifyOnNetworkStatusChange: true,
  });

  return (
    <View style={styles.screen}>
      <View style={styles.header}>
        <Text style={styles.greeting}>Hola, {session?.user.fullName}</Text>
        <Button onPress={() => void signOut()} title="Cerrar sesión" variant="link" />
      </View>

      {error ? (
        <View>
          <ErrorBanner message="No se pudieron cargar tus cuentas." />
          <Button onPress={() => void refetch()} title="Reintentar" />
        </View>
      ) : loading && !data ? (
        <ActivityIndicator accessibilityLabel="Cargando cuentas" color={colors.primary} />
      ) : (
        <FlatList
          data={data?.accounts ?? []}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          keyExtractor={(account) => account.id}
          ListEmptyComponent={<Text style={styles.empty}>Aún no tienes cuentas.</Text>}
          onRefresh={() => void refetch()}
          refreshing={loading}
          renderItem={({ item }) => (
            <AccountRow
              account={item}
              onPress={() => navigation.navigate('AccountDetail', { accountId: item.id })}
            />
          )}
        />
      )}
      <Button onPress={() => navigation.navigate('CreateAccount')} title="Nueva cuenta" />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.background, padding: spacing.md },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.md,
  },
  greeting: { color: colors.text, flexShrink: 1, fontSize: 18, fontWeight: '600' },
  row: {
    alignItems: 'center',
    backgroundColor: colors.surface,
    borderRadius: 8,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: spacing.md,
  },
  rowText: { flexShrink: 1, paddingRight: spacing.sm },
  name: { color: colors.text, fontSize: 16, fontWeight: '600' },
  meta: { color: colors.muted, fontSize: 13, marginTop: spacing.xs },
  balance: { color: colors.text, fontSize: 16, fontWeight: '700' },
  separator: { height: spacing.sm },
  empty: { color: colors.muted, marginTop: spacing.xl, textAlign: 'center' },
});
