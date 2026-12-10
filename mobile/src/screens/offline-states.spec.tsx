import { ApolloProvider } from '@apollo/client/react';
import { ServerError } from '@apollo/client/errors';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { type ReactElement, useEffect } from 'react';
import { ConnectivityBanner } from '../connectivity/ConnectivityBanner';
import {
  type Connectivity,
  ConnectivityProvider,
  useConnectivity,
} from '../connectivity/ConnectivityContext';
import { createConnectivityStore } from '../connectivity/connectivity-store';
import { createFakeServer, type Handler } from '../testing/fake-server';
import { AccountDetailScreen } from './AccountDetailScreen';
import { AccountsScreen } from './AccountsScreen';
import { BalanceHistoryScreen } from './BalanceHistoryScreen';
import * as AuthContext from '../auth/AuthContext';

// Navigation context is not available in a unit test: run the focus callback like an effect.
jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useFocusEffect: (callback: () => void) => {
      React.useEffect(() => {
        callback();
      }, [callback]);
    },
  };
});

const NOTICE = 'No se pudo actualizar. Los datos mostrados pueden no estar al día.';
const BANNER = 'Sin conexión con el servidor. Los datos mostrados pueden no estar al día.';

const account = {
  __typename: 'AccountDto',
  id: 'a1',
  accountNumber: '123456789012',
  name: 'Cuenta principal',
  type: 'SAVINGS',
  currency: 'DOP',
  balance: '1500.5',
  status: 'ACTIVE',
};

/** What a screen's request meets: a reply, no network at all, or a server that answers badly. */
type Mode = 'ok' | 'offline' | 'unwell';

function http(status: number) {
  return new ServerError(`Response not successful: Received status code ${status}`, {
    response: { status } as Response,
    bodyText: 'Bad gateway',
  });
}

/** Wraps a healthy handler so the test can switch the "network" while the screen is open. */
function switchable(healthy: Handler) {
  const state = { mode: 'ok' as Mode };
  const handler: Handler = (variables) => {
    if (state.mode === 'offline') {
      throw new TypeError('Network request failed');
    }
    if (state.mode === 'unwell') {
      throw http(502);
    }
    return healthy(variables);
  };
  return { state, handler };
}

const grabbed: { current?: Connectivity } = {};
/** Hands the connectivity API to the test, outside of rendering. */
function GrabRecover() {
  const connectivity = useConnectivity();
  useEffect(() => {
    grabbed.current = connectivity;
  });
  return null;
}

async function mount(handlers: Record<string, Handler>, screenElement: ReactElement) {
  const store = createConnectivityStore();
  const server = createFakeServer(handlers, { connectivity: store });
  const view = await render(
    <ApolloProvider client={server.client}>
      <ConnectivityProvider client={server.client} store={store}>
        {screenElement}
        <ConnectivityBanner />
        <GrabRecover />
      </ConnectivityProvider>
    </ApolloProvider>,
  );
  return { server, store, view };
}

/** A refresh (what "Reintentar" or coming back to the foreground does). */
const refresh = () => act(() => grabbed.current?.recover() ?? Promise.resolve());

beforeEach(() => {
  jest.spyOn(AuthContext, 'useAuth').mockReturnValue({
    status: 'signedIn',
    session: {
      accessToken: 't',
      expiresAt: Number.MAX_SAFE_INTEGER,
      user: { id: 'u1', email: 'ana@example.com', fullName: 'Ana Pérez' },
    },
    signIn: jest.fn(),
    signUp: jest.fn(),
    signOut: jest.fn(),
  });
  jest
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockReturnValue({ timeZone: 'America/Santo_Domingo' } as Intl.ResolvedDateTimeFormatOptions);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('AccountsScreen when a refresh fails', () => {
  const accounts = switchable(() => ({ data: { accounts: [account] } }));
  const element = (
    <AccountsScreen
      navigation={{ navigate: jest.fn() } as never}
      route={{ key: 'a', name: 'Accounts' }}
    />
  );
  beforeEach(() => {
    accounts.state.mode = 'ok';
  });

  it('keeps the accounts and says the connection was lost: the list is not thrown away', async () => {
    await mount({ Accounts: accounts.handler }, element);
    await screen.findByText('Cuenta principal');

    accounts.state.mode = 'offline';
    await refresh();

    expect(await screen.findByText(BANNER)).toBeTruthy();
    expect(screen.getByText('Cuenta principal')).toBeTruthy();
    expect(screen.queryByText('No se pudieron cargar tus cuentas.')).toBeNull();
    expect(screen.queryByText(NOTICE)).toBeNull(); // one message, not two
  });

  it('keeps the accounts and warns they may be out of date when the SERVER misbehaves', async () => {
    await mount({ Accounts: accounts.handler }, element);
    await screen.findByText('Cuenta principal');

    accounts.state.mode = 'unwell';
    await refresh();

    expect(await screen.findByText(NOTICE)).toBeTruthy();
    expect(screen.getByText('Cuenta principal')).toBeTruthy();
    expect(screen.queryByText(BANNER)).toBeNull(); // the API answered: it is reachable
  });

  it('the notice\'s "Reintentar" loads again and the notice goes away', async () => {
    const { server } = await mount({ Accounts: accounts.handler }, element);
    await screen.findByText('Cuenta principal');
    accounts.state.mode = 'unwell';
    await refresh();
    await screen.findByText(NOTICE);

    accounts.state.mode = 'ok';
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
    expect(screen.getByText('Cuenta principal')).toBeTruthy();
    expect(server.callsOf('Accounts').length).toBeGreaterThanOrEqual(3);
  });

  it('with nothing loaded yet, still shows the error; the banner recovers the whole screen', async () => {
    accounts.state.mode = 'offline';
    await mount({ Accounts: accounts.handler }, element);

    expect(await screen.findByText('No se pudieron cargar tus cuentas.')).toBeTruthy();
    expect(await screen.findByText(BANNER)).toBeTruthy();

    accounts.state.mode = 'ok';
    const retries = screen.getAllByRole('button', { name: 'Reintentar' });
    await fireEvent.press(retries[retries.length - 1] as (typeof retries)[number]); // the banner's

    expect(await screen.findByText('Cuenta principal')).toBeTruthy();
    await waitFor(() => expect(screen.queryByText(BANNER)).toBeNull());
  });
});

describe('BalanceHistoryScreen when a refresh fails', () => {
  const history = {
    __typename: 'BalanceHistory',
    accountId: 'a1',
    currency: 'DOP',
    timeZone: 'America/Santo_Domingo',
    openingBalance: '10.00',
    points: [
      { __typename: 'BalancePoint', date: '2026-12-07', balance: '30.00', entryCount: 1 },
      { __typename: 'BalancePoint', date: '2026-12-08', balance: '30.00', entryCount: 0 },
    ],
  };
  const source = switchable(() => ({ data: { balanceHistory: history } }));
  const element = (
    <BalanceHistoryScreen
      navigation={{} as never}
      route={{
        key: 'h',
        name: 'BalanceHistory',
        params: { accountId: 'a1', accountName: 'Viajes' },
      }}
    />
  );
  beforeEach(() => {
    source.state.mode = 'ok';
  });

  it('keeps the chart and the days, and says the connection was lost', async () => {
    await mount({ BalanceHistory: source.handler }, element);
    await screen.findByText('Saldo al cierre de cada día');

    source.state.mode = 'offline';
    await refresh();

    expect(await screen.findByText(BANNER)).toBeTruthy();
    expect(screen.getByText('Saldo al cierre de cada día')).toBeTruthy();
    expect(screen.getAllByTestId('daily-balance-row')).toHaveLength(2);
  });

  it('no longer shows old figures in silence: a server failure warns that they may be out of date', async () => {
    await mount({ BalanceHistory: source.handler }, element);
    await screen.findByText('Saldo al cierre de cada día');

    source.state.mode = 'unwell';
    await refresh();

    expect(await screen.findByText(NOTICE)).toBeTruthy();
    expect(screen.getByText('Saldo al cierre de cada día')).toBeTruthy();
  });

  it('shows no warning while everything works', async () => {
    await mount({ BalanceHistory: source.handler }, element);

    await screen.findByText('Saldo al cierre de cada día');

    expect(screen.queryByText(NOTICE)).toBeNull();
    expect(screen.queryByText(BANNER)).toBeNull();
  });
});

describe('AccountDetailScreen when a refresh fails', () => {
  const summary = {
    __typename: 'BalanceSummaryDto',
    accountId: 'a1',
    currency: 'DOP',
    balance: '1500.5',
    totalCredits: '2000',
    totalDebits: '499.5',
    transactionCount: 1,
  };
  const row = {
    __typename: 'TransactionDto',
    id: 't1',
    type: 'CREDIT',
    amount: '2000',
    balanceAfter: '2000',
    description: 'Depósito inicial',
    createdAt: new Date(2026, 11, 7, 10, 30).toISOString(),
  };
  const detail = switchable(() => ({ data: { account, balanceSummary: summary } }));
  const movements = switchable(() => ({
    data: {
      transactions: {
        __typename: 'TransactionPageDto',
        items: [row],
        totalCount: 1,
        page: 1,
        pageSize: 20,
        hasNextPage: false,
      },
    },
  }));
  const element = (
    <AccountDetailScreen
      navigation={{ navigate: jest.fn() } as never}
      route={{ key: 'd', name: 'AccountDetail', params: { accountId: 'a1' } }}
    />
  );
  const handlers = { AccountDetail: detail.handler, Transactions: movements.handler };
  const setAll = (mode: Mode) => {
    detail.state.mode = mode;
    movements.state.mode = mode;
  };
  beforeEach(() => setAll('ok'));

  it('recovery reloads the movements as well: they are not an Apollo query', async () => {
    const { server } = await mount(handlers, element);
    await screen.findByText('Depósito inicial');
    expect(server.callsOf('Transactions')).toHaveLength(1);

    await refresh();

    await waitFor(() => expect(server.callsOf('Transactions')).toHaveLength(2));
    expect(server.callsOf('AccountDetail').length).toBeGreaterThanOrEqual(2);
  });

  it('keeps the figures and the movements when the connection is lost', async () => {
    await mount(handlers, element);
    await screen.findByText('Depósito inicial');

    setAll('offline');
    await refresh();

    expect(await screen.findByText(BANNER)).toBeTruthy();
    expect(screen.getByText('Depósito inicial')).toBeTruthy();
    expect(screen.getByText('Cuenta principal')).toBeTruthy();
    expect(screen.queryByText(NOTICE)).toBeNull();
  });

  it('warns that the figures may be out of date when the server misbehaves', async () => {
    await mount(handlers, element);
    await screen.findByText('Depósito inicial');

    setAll('unwell');
    await refresh();

    expect(await screen.findByText(NOTICE)).toBeTruthy();
    expect(screen.getByText('Depósito inicial')).toBeTruthy();
    expect(screen.queryByText(BANNER)).toBeNull();
  });

  it('the notice\'s "Reintentar" refreshes both the figures and the movements', async () => {
    const { server } = await mount(handlers, element);
    await screen.findByText('Depósito inicial');
    setAll('unwell');
    await refresh();
    await screen.findByText(NOTICE);
    const before = server.callsOf('Transactions').length;

    setAll('ok');
    const retry = screen.getAllByRole('button', { name: 'Reintentar' })[0];
    await fireEvent.press(retry as NonNullable<typeof retry>);

    await waitFor(() => expect(screen.queryByText(NOTICE)).toBeNull());
    expect(server.callsOf('Transactions').length).toBeGreaterThan(before);
  });
});
