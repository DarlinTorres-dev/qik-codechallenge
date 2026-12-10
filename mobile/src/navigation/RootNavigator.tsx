import { ApolloProvider } from '@apollo/client/react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import { createApolloClient } from '../api/apollo-client';
import { useAuth } from '../auth/AuthContext';
import { ConnectivityBanner } from '../connectivity/ConnectivityBanner';
import { ConnectivityProvider } from '../connectivity/ConnectivityContext';
import { createConnectivityStore } from '../connectivity/connectivity-store';
import { GRAPHQL_URL } from '../config';
import { AccountDetailScreen } from '../screens/AccountDetailScreen';
import { AccountsScreen } from '../screens/AccountsScreen';
import { BalanceHistoryScreen } from '../screens/BalanceHistoryScreen';
import { CreateAccountScreen } from '../screens/CreateAccountScreen';
import { NewTransactionScreen } from '../screens/NewTransactionScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { RegisterScreen } from '../screens/RegisterScreen';
import { LoadingState } from '../ui/components';
import { colors } from '../ui/theme';
import { signedInScreenOptions } from './screen-options';
import type { AppStackParamList, AuthStackParamList } from './types';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const AppStack = createNativeStackNavigator<AppStackParamList>();

/** The screens a signed-in user can reach. */
export function SignedInNavigator() {
  return (
    <AppStack.Navigator screenOptions={signedInScreenOptions}>
      <AppStack.Screen
        component={AccountsScreen}
        name="Accounts"
        options={{ title: 'Mis cuentas' }}
      />
      <AppStack.Screen
        component={CreateAccountScreen}
        name="CreateAccount"
        options={{ title: 'Nueva cuenta' }}
      />
      <AppStack.Screen
        component={AccountDetailScreen}
        name="AccountDetail"
        options={{ title: 'Cuenta' }}
      />
      <AppStack.Screen
        component={NewTransactionScreen}
        name="NewTransaction"
        options={{ title: 'Nueva transacción' }}
      />
      <AppStack.Screen
        component={BalanceHistoryScreen}
        name="BalanceHistory"
        options={{ title: 'Evolución del saldo' }}
      />
    </AppStack.Navigator>
  );
}

function SignedInApp({ accessToken }: { accessToken: string }) {
  const { signOut } = useAuth();
  // One client per session: the cache is thrown away with it when the user signs out. Its
  // connectivity store goes with it.
  const { client, connectivity } = useMemo(() => {
    const store = createConnectivityStore();
    return {
      connectivity: store,
      client: createApolloClient({
        url: GRAPHQL_URL,
        accessToken,
        onUnauthenticated: () => void signOut(),
        connectivity: store,
      }),
    };
  }, [accessToken, signOut]);
  return (
    <ApolloProvider client={client}>
      <ConnectivityProvider client={client} store={connectivity}>
        <View style={styles.app}>
          <View style={styles.app}>
            <SignedInNavigator />
          </View>
          <ConnectivityBanner />
        </View>
      </ConnectivityProvider>
    </ApolloProvider>
  );
}

/** Chooses what to show from the auth state: nothing is rendered for a user who is not signed in. */
export function RootNavigator() {
  const { status, session } = useAuth();

  if (status === 'loading') {
    return (
      <View style={styles.loading}>
        <LoadingState label="Cargando" onBrand />
      </View>
    );
  }
  if (status === 'signedIn' && session) {
    return <SignedInApp accessToken={session.accessToken} />;
  }
  return (
    <AuthStack.Navigator screenOptions={{ headerShown: false }}>
      <AuthStack.Screen component={LoginScreen} name="Login" />
      <AuthStack.Screen component={RegisterScreen} name="Register" />
    </AuthStack.Navigator>
  );
}

const styles = StyleSheet.create({
  app: { flex: 1 },
  loading: {
    alignItems: 'center',
    backgroundColor: colors.brand,
    flex: 1,
    justifyContent: 'center',
  },
});
