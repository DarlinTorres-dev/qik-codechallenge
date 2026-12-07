import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import {
  authErrorMessage,
  type FieldErrors,
  hasErrors,
  validateRegister,
} from '../auth/validation';
import type { AuthStackParamList } from '../navigation/types';
import { Button, ErrorBanner, TextField } from '../ui/components';
import { colors, spacing } from '../ui/theme';

export function RegisterScreen({
  navigation,
}: NativeStackScreenProps<AuthStackParamList, 'Register'>) {
  const { signUp } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FieldErrors>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // A ref, not state: a second tap can arrive before React has re-rendered the disabled button.
  const inFlight = useRef(false);

  const submit = async () => {
    if (inFlight.current) {
      return;
    }
    const found = validateRegister(fullName, email, password);
    setErrors(found);
    setFailure(null);
    if (hasErrors(found)) {
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    try {
      await signUp(email.trim(), password, fullName.trim());
    } catch (error) {
      setFailure(authErrorMessage(error));
      setSubmitting(false);
      inFlight.current = false;
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Crear cuenta</Text>
        <Text style={styles.subtitle}>Regístrate para abrir tus cuentas</Text>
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
        <Button loading={submitting} onPress={() => void submit()} title="Registrarme" />
        <Button
          disabled={submitting}
          onPress={() => navigation.goBack()}
          title="Ya tengo una cuenta"
          variant="link"
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { flexGrow: 1, justifyContent: 'center', padding: spacing.lg },
  title: { color: colors.text, fontSize: 28, fontWeight: '700' },
  subtitle: { color: colors.muted, fontSize: 16, marginBottom: spacing.lg, marginTop: spacing.xs },
});
