import { useMutation } from '@apollo/client/react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { transactionErrorMessage } from '../api/errors';
import { RECORD_TRANSACTION_MUTATION } from '../api/operations';
import { parseAmountInput } from '../domain/amount';
import { formatMoney } from '../domain/money';
import type { TransactionType } from '../domain/types';
import { useIdempotencyKey } from '../hooks/useIdempotencyKey';
import { useSingleFlight } from '../hooks/useSingleFlight';
import type { AppStackParamList } from '../navigation/types';
import {
  Button,
  ErrorBanner,
  FormScreen,
  SegmentedControl,
  TextField,
  Typography,
} from '../ui/components';
import { colors, radii, spacing } from '../ui/theme';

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
  const [record] = useMutation(RECORD_TRANSACTION_MUTATION, {
    refetchQueries: ['Accounts', 'AccountDetail'],
  });
  const { pending, run } = useSingleFlight();

  const parsed = parseAmountInput(amountText);

  const submit = async () => {
    setAmountError(parsed.ok ? undefined : parsed.message);
    setFailure(null);
    if (!parsed.ok) {
      return;
    }
    const { amount } = parsed;
    const note = description.trim();
    await run(async () => {
      // The key belongs to THIS exact operation: retrying it (after a timeout, say) reuses the
      // key, so it can never be applied twice; editing the amount or the type starts a new one.
      const idempotencyKey = keyFor(`${accountId}|${type}|${amount}|${note}`);
      try {
        await record({
          variables: {
            input: { accountId, type, amount, description: note || undefined, idempotencyKey },
          },
        });
        reset();
        navigation.goBack();
      } catch (error) {
        setFailure(transactionErrorMessage(error));
      }
    });
  };

  const credit = type === 'CREDIT';
  return (
    <FormScreen>
      <Typography style={styles.account} variant="title">
        {accountName}
      </Typography>
      {failure ? <ErrorBanner message={failure} /> : null}
      <SegmentedControl label="Tipo de operación" onChange={setType} options={TYPES} value={type} />
      <TextField
        error={amountError}
        keyboardType="decimal-pad"
        label={`Monto (${currency})`}
        onChangeText={setAmountText}
        placeholder="0.00"
        value={amountText}
      />
      {parsed.ok ? (
        <View style={[styles.preview, credit ? styles.previewCredit : styles.previewDebit]}>
          <Typography tone={credit ? 'positive' : 'negative'} variant="bodyStrong">
            {`${credit ? 'Se acreditarán' : 'Se debitarán'} ${formatMoney(parsed.amount, currency)}`}
          </Typography>
        </View>
      ) : null}
      <TextField
        label="Descripción (opcional)"
        maxLength={MAX_DESCRIPTION_LENGTH}
        onChangeText={setDescription}
        value={description}
      />
      <Button
        loading={pending}
        onPress={() => void submit()}
        title={credit ? 'Registrar crédito' : 'Registrar débito'}
      />
    </FormScreen>
  );
}

const styles = StyleSheet.create({
  account: { marginBottom: spacing.md },
  preview: { borderRadius: radii.md, marginBottom: spacing.md, padding: spacing.md },
  previewCredit: { backgroundColor: colors.positiveSoft },
  previewDebit: { backgroundColor: colors.negativeSoft },
});
