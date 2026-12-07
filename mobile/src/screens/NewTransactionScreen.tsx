import { useMutation } from '@apollo/client/react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text } from 'react-native';
import { errorMessage } from '../api/errors';
import { RECORD_TRANSACTION_MUTATION } from '../api/operations';
import { parseAmountInput } from '../domain/amount';
import { formatMoney } from '../domain/money';
import type { TransactionType } from '../domain/types';
import { useIdempotencyKey } from '../hooks/useIdempotencyKey';
import type { AppStackParamList } from '../navigation/types';
import { Button, ErrorBanner, SegmentedControl, TextField } from '../ui/components';
import { colors, spacing } from '../ui/theme';

const MAX_DESCRIPTION_LENGTH = 140;

const TYPES = [
  { value: 'CREDIT', label: 'Crédito (depósito)' },
  { value: 'DEBIT', label: 'Débito (retiro)' },
] as const;

export function NewTransactionScreen({
  navigation,
  route,
}: NativeStackScreenProps<AppStackParamList, 'NewTransaction'>) {
  const { accountId, accountName, currency } = route.params;
  const [type, setType] = useState<TransactionType>('CREDIT');
  const [amountText, setAmountText] = useState('');
  const [description, setDescription] = useState('');
  const [amountError, setAmountError] = useState<string | undefined>();
  const [failure, setFailure] = useState<string | null>(null);
  const { keyFor, reset } = useIdempotencyKey();
  const [record, { loading }] = useMutation(RECORD_TRANSACTION_MUTATION, {
    refetchQueries: ['Accounts', 'AccountDetail'],
  });

  // A ref, not state: a second tap can arrive before React has re-rendered the disabled button.
  const inFlight = useRef(false);

  const submit = async () => {
    if (inFlight.current) {
      return;
    }
    const parsed = parseAmountInput(amountText);
    setAmountError(parsed.ok ? undefined : parsed.message);
    setFailure(null);
    if (!parsed.ok) {
      return;
    }
    const note = description.trim();
    // The key belongs to THIS exact operation: retrying it (after a timeout, say) reuses the key,
    // so it can never be applied twice; editing the amount or the type starts a new operation.
    const idempotencyKey = keyFor(`${accountId}|${type}|${parsed.amount}|${note}`);
    inFlight.current = true;
    try {
      await record({
        variables: {
          input: {
            accountId,
            type,
            amount: parsed.amount,
            description: note || undefined,
            idempotencyKey,
          },
        },
      });
      reset();
      navigation.goBack();
    } catch (error) {
      setFailure(errorMessage(error));
    } finally {
      inFlight.current = false;
    }
  };

  const preview = (() => {
    const parsed = parseAmountInput(amountText);
    return parsed.ok ? formatMoney(parsed.amount, currency) : null;
  })();

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.flex}
    >
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.account}>{accountName}</Text>
        {failure ? <ErrorBanner message={failure} /> : null}
        <SegmentedControl
          label="Tipo de operación"
          onChange={setType}
          options={TYPES}
          value={type}
        />
        <TextField
          error={amountError}
          keyboardType="decimal-pad"
          label={`Monto (${currency})`}
          onChangeText={setAmountText}
          placeholder="0.00"
          value={amountText}
        />
        {preview ? (
          <Text style={styles.preview}>
            {type === 'CREDIT' ? 'Se acreditarán' : 'Se debitarán'} {preview}
          </Text>
        ) : null}
        <TextField
          label="Descripción (opcional)"
          maxLength={MAX_DESCRIPTION_LENGTH}
          onChangeText={setDescription}
          value={description}
        />
        <Button
          loading={loading}
          onPress={() => void submit()}
          title={type === 'CREDIT' ? 'Registrar crédito' : 'Registrar débito'}
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  content: { padding: spacing.lg },
  account: { color: colors.text, fontSize: 20, fontWeight: '700', marginBottom: spacing.md },
  preview: { color: colors.muted, fontSize: 14, marginBottom: spacing.md, marginTop: -spacing.sm },
});
