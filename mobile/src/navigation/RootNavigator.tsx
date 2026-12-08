import { ApolloProvider } from '@apollo/client/react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { createApolloClient } from '../api/apollo-client';
import { useAuth } from '../auth/AuthContext';
import { GRAPHQL_URL } from '../config';
import { AccountDetailScreen } from '../screens/AccountDetailScreen';
import { AccountsScreen } from '../screens/AccountsScreen';
import { CreateAccountScreen } from '../screens/CreateAccountScreen';
import { NewTransactionScreen } from '../screens/NewTransactionScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { RegisterScreen } from '../screens/RegisterScreen';
import { colors } from '../ui/theme';
import type { AppStackParamList, AuthStackParamList } from './types';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const AppStack = createNativeStackNavigator<AppStackParamList>();

/** The screens a signed-in user can reach. */
export function SignedInNavigator() {
  return (
    <AppStack.Navigator>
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
    </AppStack.Navigator>
  );
}

function SignedInApp({ accessToken }: { accessToken: string }) {
  const { signOut } = useAuth();
  // One client per session: the cache is thrown away with it when the user signs out.
  const client = useMemo(
    () =>
      createApolloClient({
        url: GRAPHQL_URL,
        accessToken,
        onUnauthenticated: () => void signOut(),
      }),
    [accessToken, signOut],
  );
  return (
    <ApolloProvider client={client}>
      <SignedInNavigator />
    </ApolloProvider>
  );
}

/** Chooses what to show from the auth state: nothing is rendered for a user who is not signed in. */
export function RootNavigator() {
  const { status, session } = useAuth();

  if (status === 'loading') {
    return (
      <View
        style={{
          alignItems: 'center',
          backgroundColor: colors.background,
          flex: 1,
          justifyContent: 'center',
        }}
      >
        <ActivityIndicator accessibilityLabel="Cargando" color={colors.primary} />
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
