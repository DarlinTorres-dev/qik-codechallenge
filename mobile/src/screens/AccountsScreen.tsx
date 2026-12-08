import { useQuery } from '@apollo/client/react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { FlatList, StyleSheet, View } from 'react-native';
import { ACCOUNTS_QUERY } from '../api/operations';
import { useAuth } from '../auth/AuthContext';
import { AccountListItem } from '../components/AccountListItem';
import type { AppStackParamList } from '../navigation/types';
import { Button, EmptyState, ErrorState, LoadingState, Screen, Typography } from '../ui/components';
import { colors, radii, spacing } from '../ui/theme';

/** First authenticated screen: proves the whole chain (token → GraphQL → data). */
export function AccountsScreen({
  navigation,
}: NativeStackScreenProps<AppStackParamList, 'Accounts'>) {
  const { session, signOut } = useAuth();
  const { data, loading, error, refetch } = useQuery(ACCOUNTS_QUERY, {
    notifyOnNetworkStatusChange: true,
  });

  return (
    <Screen>
      <View style={styles.masthead}>
        <Typography numberOfLines={1} style={styles.greeting} tone="onBrand" variant="title">
          {`Hola, ${session?.user.fullName ?? ''}`}
        </Typography>
        <Button
          onPress={() => void signOut()}
          size="compact"
          title="Cerrar sesión"
          variant="ghostInverse"
        />
      </View>

      <View style={styles.body}>
        {error ? (
          <View style={styles.padded}>
            <ErrorState
              message="No se pudieron cargar tus cuentas."
              onRetry={() => void refetch()}
            />
          </View>
        ) : loading && !data ? (
          <LoadingState label="Cargando cuentas" />
        ) : (
          <FlatList
            contentContainerStyle={styles.list}
            data={data?.accounts ?? []}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            keyExtractor={(account) => account.id}
            ListEmptyComponent={<EmptyState message="Aún no tienes cuentas." />}
            onRefresh={() => void refetch()}
            refreshing={loading}
            renderItem={({ item }) => (
              <AccountListItem
                account={item}
                onPress={() => navigation.navigate('AccountDetail', { accountId: item.id })}
              />
            )}
          />
        )}
      </View>

      <View style={styles.footer}>
        <Button onPress={() => navigation.navigate('CreateAccount')} title="Nueva cuenta" />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  masthead: {
    alignItems: 'center',
    backgroundColor: colors.brand,
    borderBottomLeftRadius: radii.xl,
    borderBottomRightRadius: radii.xl,
    flexDirection: 'row',
    gap: spacing.md,
    justifyContent: 'space-between',
    paddingBottom: spacing.lg,
    paddingHorizontal: spacing.lg,
  },
  greeting: { flexShrink: 1 },
  body: { flex: 1 },
  padded: { padding: spacing.md },
  list: { flexGrow: 1, padding: spacing.md },
  separator: { height: spacing.sm },
  footer: { padding: spacing.md },
});
