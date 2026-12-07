import { useMutation } from '@apollo/client/react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { errorMessage } from '../api/errors';
import { CREATE_ACCOUNT_MUTATION } from '../api/operations';
import type { AccountType, Currency } from '../domain/types';
import type { AppStackParamList } from '../navigation/types';
import { Button, ErrorBanner, SegmentedControl, TextField } from '../ui/components';
import { colors, spacing } from '../ui/theme';

const MAX_NAME_LENGTH = 60;

const TYPES = [
  { value: 'SAVINGS', label: 'Ahorros' },
  { value: 'CHECKING', label: 'Corriente' },
] as const;
const CURRENCIES = [
  { value: 'DOP', label: 'Pesos (DOP)' },
  { value: 'USD', label: 'Dólares (USD)' },
] as const;

export function CreateAccountScreen({
  navigation,
}: NativeStackScreenProps<AppStackParamList, 'CreateAccount'>) {
  const [name, setName] = useState('');
  const [type, setType] = useState<AccountType>('SAVINGS');
  const [currency, setCurrency] = useState<Currency>('DOP');
  const [nameError, setNameError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const [createAccount, { loading }] = useMutation(CREATE_ACCOUNT_MUTATION, {
    refetchQueries: ['Accounts'],
  });

  // A ref, not state: a second tap can arrive before React has re-rendered the disabled button.
  const inFlight = useRef(false);

  const submit = async () => {
    if (inFlight.current) {
      return;
    }
    const trimmed = name.trim();
    const problem = !trimmed
      ? 'Ingresa un nombre para la cuenta.'
      : trimmed.length > MAX_NAME_LENGTH
        ? `El nombre no puede superar ${MAX_NAME_LENGTH} caracteres.`
        : undefined;
    setNameError(problem);
    setFailure(null);
    if (problem) {
      return;
    }
    inFlight.current = true;
    try {
      await createAccount({ variables: { input: { name: trimmed, type, currency } } });
      navigation.goBack();
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      inFlight.current = false;
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        {failure ? <ErrorBanner message={failure} /> : null}
        <TextField
          error={nameError}
          label="Nombre de la cuenta"
          maxLength={MAX_NAME_LENGTH + 20}
          onChangeText={setName}
          placeholder="Ej. Ahorros del hogar"
          value={name}
        />
        <SegmentedControl label="Tipo de cuenta" onChange={setType} options={TYPES} value={type} />
        <SegmentedControl
          label="Moneda"
          onChange={setCurrency}
          options={CURRENCIES}
          value={currency}
        />
        <Button loading={loading} onPress={() => void submit()} title="Crear cuenta" />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg },
});
