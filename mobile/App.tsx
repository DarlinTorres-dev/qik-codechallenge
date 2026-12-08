import { NavigationContainer } from '@react-navigation/native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AuthProvider } from './src/auth/AuthContext';
import { createAuthApi } from './src/auth/auth-api';
import { SecureSessionStorage } from './src/auth/session-storage';
import { API_URL } from './src/config';
import { RootNavigator } from './src/navigation/RootNavigator';

const authApi = createAuthApi({ baseUrl: API_URL });
const sessionStorage = new SecureSessionStorage();

export default function App() {
  return (
    <SafeAreaProvider>
      <AuthProvider api={authApi} storage={sessionStorage}>
        <NavigationContainer>
          <RootNavigator />
        </NavigationContainer>
        <StatusBar style="light" />
      </AuthProvider>
    </SafeAreaProvider>
  );
}
