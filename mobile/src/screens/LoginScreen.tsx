import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { authErrorMessage, type FieldErrors, hasErrors, validateLogin } from '../auth/validation';
import { AuthLayout } from '../components/AuthLayout';
import { useSingleFlight } from '../hooks/useSingleFlight';
import type { AuthStackParamList } from '../navigation/types';
import { Button, ErrorBanner, TextField } from '../ui/components';
import { spacing } from '../ui/theme';

export function LoginScreen({ navigation }: NativeStackScreenProps<AuthStackParamList, 'Login'>) {
  const { signIn } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const { pending, run } = useSingleFlight();

  const submit = async () => {
    const found = validateLogin(email, password);
    setErrors(found);
    setFailure(null);
    if (hasErrors(found)) {
      return;
    }
    await run(async () => {
      try {
        await signIn(email.trim(), password);
        // On success the navigator swaps this screen out: nothing else to do.
      } catch (error) {
        setFailure(authErrorMessage(error));
      }
    });
  };

  return (
    <AuthLayout subtitle="Inicia sesión para ver tus cuentas" title="Qik Banco Digital">
      {failure ? <ErrorBanner message={failure} /> : null}
      <TextField
        autoCapitalize="none"
        autoComplete="email"
        autoCorrect={false}
        error={errors.email}
        keyboardType="email-address"
        label="Correo electrónico"
        onChangeText={setEmail}
        value={email}
      />
      <TextField
        autoCapitalize="none"
        autoComplete="current-password"
        autoCorrect={false}
        error={errors.password}
        label="Contraseña"
        onChangeText={setPassword}
        secureTextEntry
        value={password}
      />
      <View style={styles.actions}>
        <Button loading={pending} onPress={() => void submit()} title="Iniciar sesión" />
        <Button
          disabled={pending}
          onPress={() => navigation.navigate('Register')}
          title="Crear una cuenta"
          variant="ghost"
        />
      </View>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.sm, marginTop: spacing.sm },
});
