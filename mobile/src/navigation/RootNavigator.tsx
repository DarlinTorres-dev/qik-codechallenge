import { ApolloProvider } from '@apollo/client/react';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { useMemo } from 'react';
import { ActivityIndicator, View } from 'react-native';
import { createApolloClient } from '../api/apollo-client';
import { useAuth } from '../auth/AuthContext';
import { GRAPHQL_URL } from '../config';
import { AccountsScreen } from '../screens/AccountsScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { RegisterScreen } from '../screens/RegisterScreen';
import { colors } from '../ui/theme';
import type { AppStackParamList, AuthStackParamList } from './types';

const AuthStack = createNativeStackNavigator<AuthStackParamList>();
const AppStack = createNativeStackNavigator<AppStackParamList>();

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
      <AppStack.Navigator>
        <AppStack.Screen
          component={AccountsScreen}
          name="Accounts"
          options={{ title: 'Mis cuentas' }}
        />
      </AppStack.Navigator>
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
