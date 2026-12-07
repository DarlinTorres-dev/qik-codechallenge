import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import {
  createFakeServer,
  deferred,
  graphQlFailure,
  type Handler,
  renderWithServer,
} from '../testing/fake-server';
import { NewTransactionScreen } from './NewTransactionScreen';

let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, '0')}`),
}));

const recorded = (id = 't1') => ({
  data: {
    recordTransaction: {
      __typename: 'TransactionDto',
      id,
      accountId: 'a1',
      type: 'CREDIT',
      amount: '100.5',
      balanceAfter: '100.5',
      description: null,
      createdAt: new Date().toISOString(),
    },
  },
});

const navigation = { goBack: jest.fn() };

async function mount(record: Handler) {
  const server = createFakeServer({ RecordTransaction: record });
  await renderWithServer(
    <NewTransactionScreen
      navigation={navigation as never}
      route={{
        key: 'n',
        name: 'NewTransaction',
        params: { accountId: 'a1', accountName: 'Cuenta principal', currency: 'DOP' },
      }}
    />,
    server,
  );
  return server;
}

const typeAmount = (text: string) =>
  fireEvent.changeText(screen.getByLabelText('Monto (DOP)'), text);
const submit = (title = 'Registrar crédito') =>
  fireEvent.press(screen.getByRole('button', { name: title }));

beforeEach(() => {
  mockUuid = 0;
  navigation.goBack.mockClear();
});

describe('NewTransactionScreen: validation', () => {
  it('asks for an amount and does not call the server', async () => {
    const server = await mount(() => recorded());

    await submit();

    expect(screen.getByText('Ingresa un monto.')).toBeTruthy();
    expect(server.calls).toHaveLength(0);
  });

  it.each([
    ['0', 'El monto debe ser mayor que cero.'],
    ['0.00', 'El monto debe ser mayor que cero.'],
    ['12.345', 'Ingresa un monto válido, con hasta 2 decimales.'],
    ['-5', 'Ingresa un monto válido, con hasta 2 decimales.'],
    ['abc', 'Ingresa un monto válido, con hasta 2 decimales.'],
  ])('rejects the amount "%s" locally', async (text, message) => {
    const server = await mount(() => recorded());
    await typeAmount(text);

    await submit();

    expect(screen.getByText(message)).toBeTruthy();
    expect(server.calls).toHaveLength(0);
  });
});

describe('NewTransactionScreen: recording', () => {
  it('records a credit with the exact amount, a key the backend accepts, and goes back', async () => {
    const server = await mount(() => recorded());
    await typeAmount('100.50');

    await submit();

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1));
    const [variables] = server.callsOf('RecordTransaction');
    expect(variables).toEqual({
      input: {
        accountId: 'a1',
        type: 'CREDIT',
        amount: '100.50',
        description: undefined,
        idempotencyKey: expect.stringMatching(/^[A-Za-z0-9._:-]{8,64}$/),
      },
    });
  });

  it('records a debit with a trimmed description, and omits a blank one', async () => {
    const server = await mount(() => recorded());
    await fireEvent.press(screen.getByRole('radio', { name: 'Débito (retiro)' }));
    await typeAmount('25,5');
    await fireEvent.changeText(screen.getByLabelText('Descripción (opcional)'), '  Pago de luz  ');

    await submit('Registrar débito');

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(server.callsOf('RecordTransaction')[0]).toMatchObject({
      input: { type: 'DEBIT', amount: '25.5', description: 'Pago de luz' },
    });
  });

  it('previews what will be posted, and the button names the operation', async () => {
    await mount(() => recorded());
    await typeAmount('1500.5');

    expect(screen.getByText('Se acreditarán RD$ 1,500.50')).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: 'Débito (retiro)' }));
    expect(screen.getByText('Se debitarán RD$ 1,500.50')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Registrar débito' })).toBeTruthy();
  });

  it('explains insufficient funds, stays on the form and lets the user fix the amount', async () => {
    let attempts = 0;
    const server = await mount(() => {
      attempts++;
      return attempts === 1
        ? graphQlFailure('INSUFFICIENT_FUNDS', 'Insufficient funds')
        : recorded();
    });
    await fireEvent.press(screen.getByRole('radio', { name: 'Débito (retiro)' }));
    await typeAmount('999999');

    await submit('Registrar débito');

    expect(
      await screen.findByText('Fondos insuficientes: el monto es mayor que el saldo disponible.'),
    ).toBeTruthy();
    expect(navigation.goBack).not.toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Registrar débito' })).toBeEnabled();

    await typeAmount('10');
    await submit('Registrar débito');

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    expect(server.callsOf('RecordTransaction')).toHaveLength(2);
  });

  it.each([
    ['LEDGER_BUSY', /ocupada con otra operación/],
    ['RATE_LIMITED', /Demasiadas operaciones/],
    ['ACCOUNT_NOT_ACTIVE', /no está activa/],
    ['NOT_FOUND', /No se encontró la cuenta/],
  ])('shows our own message for %s', async (code, message) => {
    await mount(() => graphQlFailure(code));
    await typeAmount('10');

    await submit();

    expect(await screen.findByText(message)).toBeTruthy();
    expect(screen.queryByText(/server detail/)).toBeNull();
    expect(navigation.goBack).not.toHaveBeenCalled();
  });

  it('never shows an unrecognised server message', async () => {
    await mount(() => graphQlFailure('SOMETHING_NEW', 'SQL: deadlock detected on table ledger'));
    await typeAmount('10');

    await submit();

    expect(
      await screen.findByText('Ocurrió un error inesperado. Inténtalo de nuevo.'),
    ).toBeTruthy();
    expect(screen.queryByText(/deadlock/)).toBeNull();
  });

  it('two taps in the same instant, before the screen re-renders, post only once', async () => {
    const gate = deferred<ReturnType<typeof recorded>>();
    const server = await mount(() => gate.promise);
    await typeAmount('10');
    const button = screen.getByRole('button', { name: 'Registrar crédito' });

    await act(async () => {
      void fireEvent.press(button);
      void fireEvent.press(button);
    });

    expect(server.callsOf('RecordTransaction')).toHaveLength(1);
    gate.resolve(recorded());
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalledTimes(1));
  });

  it('ignores a second tap while the operation is in flight (no double posting)', async () => {
    const gate = deferred<ReturnType<typeof recorded>>();
    const server = await mount(() => gate.promise);
    await typeAmount('10');

    await submit();
    await submit();

    expect(server.callsOf('RecordTransaction')).toHaveLength(1);
    gate.resolve(recorded());
    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
  });
});

describe('NewTransactionScreen: idempotency (a retry can never apply twice)', () => {
  const keyOf = (variables: Record<string, unknown> | undefined) =>
    (variables?.input as { idempotencyKey: string }).idempotencyKey;

  it('reuses the SAME key when the user retries the same operation after a network failure', async () => {
    let attempts = 0;
    const server = await mount(() => {
      attempts++;
      if (attempts === 1) {
        throw new Error('Network request failed'); // the server may or may not have applied it
      }
      return recorded();
    });
    await typeAmount('10');

    await submit();
    expect(await screen.findByText(/No se pudo conectar/)).toBeTruthy();
    await submit();

    await waitFor(() => expect(navigation.goBack).toHaveBeenCalled());
    const [first, second] = server.callsOf('RecordTransaction');
    expect(keyOf(second)).toBe(keyOf(first));
  });

  it('uses a NEW key when the user changes the amount (a different operation)', async () => {
    const server = await mount(() => {
      throw new Error('Network request failed');
    });
    await typeAmount('10');
    await submit();
    await screen.findByText(/No se pudo conectar/);

    await typeAmount('11');
    await submit();

    await waitFor(() => expect(server.callsOf('RecordTransaction')).toHaveLength(2));
    const [first, second] = server.callsOf('RecordTransaction');
    expect(keyOf(second)).not.toBe(keyOf(first));
  });

  it('uses a NEW key when only the type changes', async () => {
    const server = await mount(() => {
      throw new Error('Network request failed');
    });
    await typeAmount('10');
    await submit();
    await screen.findByText(/No se pudo conectar/);

    await fireEvent.press(screen.getByRole('radio', { name: 'Débito (retiro)' }));
    await submit('Registrar débito');

    await waitFor(() => expect(server.callsOf('RecordTransaction')).toHaveLength(2));
    const [first, second] = server.callsOf('RecordTransaction');
    expect(keyOf(second)).not.toBe(keyOf(first));
  });
});
