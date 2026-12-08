import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import {
  authErrorMessage,
  type FieldErrors,
  hasErrors,
  validateRegister,
} from '../auth/validation';
import { AuthLayout } from '../components/AuthLayout';
import { useSingleFlight } from '../hooks/useSingleFlight';
import type { AuthStackParamList } from '../navigation/types';
import { Button, ErrorBanner, TextField } from '../ui/components';
import { spacing } from '../ui/theme';

export function RegisterScreen({
  navigation,
}: NativeStackScreenProps<AuthStackParamList, 'Register'>) {
  const { signUp } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const { pending, run } = useSingleFlight();

  const submit = async () => {
    const found = validateRegister(fullName, email, password);
    setErrors(found);
    setFailure(null);
    if (hasErrors(found)) {
      return;
    }
    await run(async () => {
      try {
        await signUp(email.trim(), password, fullName.trim());
      } catch (error) {
        setFailure(authErrorMessage(error));
      }
    });
  };

  return (
    <AuthLayout subtitle="Regístrate para abrir tus cuentas" title="Crear cuenta">
      {failure ? <ErrorBanner message={failure} /> : null}
      <TextField
        autoCapitalize="words"
        autoComplete="name"
        error={errors.fullName}
        label="Nombre completo"
        onChangeText={setFullName}
        value={fullName}
      />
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
        autoComplete="new-password"
        autoCorrect={false}
        error={errors.password}
        label="Contraseña"
        onChangeText={setPassword}
        secureTextEntry
        value={password}
      />
      <View style={styles.actions}>
        <Button loading={pending} onPress={() => void submit()} title="Registrarme" />
        <Button
          disabled={pending}
          onPress={() => navigation.goBack()}
          title="Ya tengo una cuenta"
          variant="ghost"
        />
      </View>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  actions: { gap: spacing.sm, marginTop: spacing.sm },
});
