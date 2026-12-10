import { NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as AuthContext from '../auth/AuthContext';
import { RootNavigator } from './RootNavigator';

jest.mock('../config', () => ({
  API_URL: 'http://api.test',
  GRAPHQL_URL: 'http://api.test/graphql',
}));

let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, '0')}`),
}));

const BANNER = 'Sin conexión con el servidor. Los datos mostrados pueden no estar al día.';

/**
 * The REAL app (navigator, screens, Apollo client with its timeout and connectivity links), with
 * only the network replaced: `fetch` answers like the API, or like a dead connection.
 */
const account = {
  __typename: 'AccountDto',
  id: 'a1',
  accountNumber: '123456789012',
  name: 'Cuenta principal',
  type: 'SAVINGS',
  currency: 'DOP',
  balance: '0.00',
  status: 'ACTIVE',
};
const summary = {
  __typename: 'BalanceSummaryDto',
  accountId: 'a1',
  currency: 'DOP',
  balance: '0.00',
  totalCredits: '0.00',
  totalDebits: '0.00',
  transactionCount: 0,
};
const emptyPage = {
  __typename: 'TransactionPageDto',
  items: [],
  totalCount: 0,
  page: 1,
  pageSize: 20,
  hasNextPage: false,
};
const recorded = {
  __typename: 'TransactionDto',
  id: 't1',
  accountId: 'a1',
  type: 'CREDIT',
  amount: '100.00',
  balanceAfter: '100.00',
  description: null,
  createdAt: new Date(2026, 11, 7, 10, 0).toISOString(),
};

const DATA: Record<string, unknown> = {
  Accounts: { accounts: [account] },
  AccountDetail: { account, balanceSummary: summary },
  Transactions: { transactions: emptyPage },
  RecordTransaction: { recordTransaction: recorded },
};

type Network = 'up' | 'down' | 'hang';
interface Sent {
  operationName: string;
  variables: Record<string, unknown>;
}

function installNetwork() {
  const world = { network: 'up' as Network, sent: [] as Sent[] };
  jest.spyOn(globalThis, 'fetch').mockImplementation((_url, init) => {
    const body = JSON.parse(String(init?.body)) as Sent;
    world.sent.push({ operationName: body.operationName, variables: body.variables });
    if (world.network === 'down') {
      return Promise.reject(new TypeError('Network request failed'));
    }
    if (world.network === 'hang') {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () =>
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })),
        );
      });
    }
    const text = JSON.stringify({ data: DATA[body.operationName] });
    return Promise.resolve({
      ok: true,
      status: 200,
      headers: new Headers({ 'content-type': 'application/json' }),
      text: () => Promise.resolve(text),
    } as unknown as Response);
  });
  return world;
}

async function openApp() {
  jest.spyOn(AuthContext, 'useAuth').mockReturnValue({
    status: 'signedIn',
    session: {
      accessToken: 'jwt',
      expiresAt: Number.MAX_SAFE_INTEGER,
      user: { id: 'u1', email: 'ana@example.com', fullName: 'Ana Pérez' },
    },
    signIn: jest.fn(),
    signUp: jest.fn(),
    signOut: jest.fn(),
  });
  await render(
    <NavigationContainer>
      <RootNavigator />
    </NavigationContainer>,
  );
}

beforeEach(() => {
  mockUuid = 0;
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('offline flow (real app, fake network)', () => {
  it('shows no banner while the API answers', async () => {
    installNetwork();
    await openApp();

    await screen.findByText('Cuenta principal');

    expect(screen.queryByText(BANNER)).toBeNull();
  });

  it('a failed first load shows the banner, and "Reintentar" recovers the whole screen', async () => {
    const world = installNetwork();
    world.network = 'down';
    await openApp();

    expect(await screen.findByText('No se pudieron cargar tus cuentas.')).toBeTruthy();
    expect(await screen.findByText(BANNER)).toBeTruthy();

    world.network = 'up';
    const retries = screen.getAllByRole('button', { name: 'Reintentar' });
    await fireEvent.press(retries[retries.length - 1] as (typeof retries)[number]);

    expect(await screen.findByText('Cuenta principal')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(BANNER)).toBeNull());
  });

  it('a request that never answers is given up on after 15 seconds, and says so', async () => {
    jest.useFakeTimers();
    const world = installNetwork();
    world.network = 'hang';
    await openApp();

    await act(() => jest.advanceTimersByTimeAsync(14_999));
    expect(screen.queryByText('No se pudieron cargar tus cuentas.')).toBeNull();
    await act(() => jest.advanceTimersByTimeAsync(1));

    expect(await screen.findByText('No se pudieron cargar tus cuentas.')).toBeTruthy();
    expect(screen.getByText(BANNER)).toBeTruthy();
    expect(world.sent.filter((s) => s.operationName === 'Accounts')).toHaveLength(1); // not re-sent
  });

  it('a credit lost to the network says the outcome is unknown, and retrying sends the SAME operation', async () => {
    const world = installNetwork();
    await openApp();
    await fireEvent.press(await screen.findByText('Cuenta principal'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Nueva transacción' }));
    await fireEvent.changeText(await screen.findByLabelText('Monto (DOP)'), '100');

    world.network = 'down';
    await fireEvent.press(screen.getByRole('button', { name: 'Registrar crédito' }));

    expect(
      await screen.findByText(/no se pudo confirmar si la operación se registró/),
    ).toBeTruthy();
    expect(
      screen.getByText(/Revisa los movimientos de la cuenta antes de operar de nuevo/),
    ).toBeTruthy();
    expect(await screen.findByText(BANNER)).toBeTruthy();

    world.network = 'up';
    await fireEvent.press(screen.getByRole('button', { name: 'Registrar crédito' }));
    await waitFor(() => expect(screen.queryByLabelText('Monto (DOP)')).toBeNull()); // back on the detail

    const writes = world.sent.filter((s) => s.operationName === 'RecordTransaction');
    expect(writes).toHaveLength(2);
    const [first, second] = writes as [Sent, Sent];
    expect(second.variables).toEqual(first.variables); // same key, same amount, same everything
    expect((first.variables.input as { idempotencyKey: string }).idempotencyKey).toMatch(
      /^[A-Za-z0-9._:-]{8,64}$/,
    );
    await waitFor(() => expect(screen.queryByText(BANNER)).toBeNull()); // the retry reached the API
  });
});
