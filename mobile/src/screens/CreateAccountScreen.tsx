import { useMutation } from '@apollo/client/react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { createAccountErrorMessage } from '../api/errors';
import { CREATE_ACCOUNT_MUTATION } from '../api/operations';
import { ACCOUNT_TYPE_LABEL } from '../domain/labels';
import type { AccountType, Currency } from '../domain/types';
import { useSingleFlight } from '../hooks/useSingleFlight';
import type { AppStackParamList } from '../navigation/types';
import { Button, ErrorBanner, FormScreen, SegmentedControl, TextField } from '../ui/components';

const MAX_NAME_LENGTH = 60;

const TYPES = [
  { value: 'SAVINGS', label: ACCOUNT_TYPE_LABEL.SAVINGS },
  { value: 'CHECKING', label: ACCOUNT_TYPE_LABEL.CHECKING },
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
  const [createAccount] = useMutation(CREATE_ACCOUNT_MUTATION, {
    refetchQueries: ['Accounts'],
  });
  const { pending, run } = useSingleFlight();

  const submit = async () => {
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
    await run(async () => {
      try {
        await createAccount({ variables: { input: { name: trimmed, type, currency } } });
        navigation.goBack();
      } catch (error) {
        setFailure(createAccountErrorMessage(error));
      }
    });
  };

  return (
    <FormScreen>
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
      <Button loading={pending} onPress={() => void submit()} title="Crear cuenta" />
    </FormScreen>
  );
}
