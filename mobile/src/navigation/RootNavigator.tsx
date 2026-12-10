import { ApolloProvider } from '@apollo/client/react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo } from 'react';
import { Image, StyleSheet, View } from 'react-native';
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
import { colors, spacing } from '../ui/theme';
import { signedInScreenOptions } from './screen-options';
import type { AppStackParamList, AuthStackParamList } from './types';

/** Matches `imageWidth` of the expo-splash-screen plugin in app.json. */
export const SPLASH_MARK_SIZE = 240;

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
        {/* The same mark, size and colour as the native splash, so the hand-over is seamless. */}
        <Image
          accessibilityIgnoresInvertColors
          source={require('../../assets/splash-icon.png')}
          style={styles.mark}
          testID="brand-mark"
        />
        <View style={styles.spinner}>
          <LoadingState label="Cargando" />
        </View>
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
    backgroundColor: colors.surface,
    flex: 1,
    justifyContent: 'center',
  },
  // The `imageWidth` of the native splash in app.json.
  mark: { height: SPLASH_MARK_SIZE, width: SPLASH_MARK_SIZE },
  // Below the mark, out of the flow, so the mark stays exactly where the native splash put it.
  spinner: { bottom: spacing.xxl * 2, position: 'absolute' },
});
