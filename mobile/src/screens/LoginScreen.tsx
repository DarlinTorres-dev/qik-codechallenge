import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { useAuth } from '../auth/AuthContext';
import { authErrorMessage, type FieldErrors, hasErrors, validateLogin } from '../auth/validation';
import type { AuthStackParamList } from '../navigation/types';
import { Button, ErrorBanner, TextField } from '../ui/components';
import { colors, spacing } from '../ui/theme';

export function LoginScreen({ navigation }: NativeStackScreenProps<AuthStackParamList, 'Login'>) {
  const { signIn } = useAuth();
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
    const found = validateLogin(email, password);
    setErrors(found);
    setFailure(null);
    if (hasErrors(found)) {
      return;
    }
    inFlight.current = true;
    setSubmitting(true);
    try {
      await signIn(email.trim(), password);
    } catch (error) {
      setFailure(authErrorMessage(error));
      setSubmitting(false);
      inFlight.current = false;
    }
    // On success the navigator swaps this screen out: nothing else to do.
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.title}>Qik Banco Digital</Text>
        <Text style={styles.subtitle}>Inicia sesión para ver tus cuentas</Text>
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
        <Button loading={submitting} onPress={() => void submit()} title="Iniciar sesión" />
        <Button
          disabled={submitting}
          onPress={() => navigation.navigate('Register')}
          title="Crear una cuenta"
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
