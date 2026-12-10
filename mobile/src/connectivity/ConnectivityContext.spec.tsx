import { ApolloProvider, useQuery } from '@apollo/client/react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { useEffect } from 'react';
import { AppState, type AppStateStatus, Text } from 'react-native';
import { ACCOUNTS_QUERY } from '../api/operations';
import { createFakeServer, type FakeServer } from '../testing/fake-server';
import { ConnectivityBanner } from './ConnectivityBanner';
import {
  type Connectivity,
  ConnectivityProvider,
  useConnectivity,
  useOnRecovery,
} from './ConnectivityContext';
import { createConnectivityStore, type ConnectivityStore } from './connectivity-store';

const account = {
  __typename: 'AccountDto',
  id: 'a1',
  accountNumber: '123456789012',
  name: 'Main',
  type: 'SAVINGS',
  currency: 'DOP',
  balance: '10.50',
  status: 'ACTIVE',
};

/** A screen that reads accounts, so there is an ACTIVE Apollo query to recover. */
function AccountsProbe() {
  const { data, error } = useQuery(ACCOUNTS_QUERY, { notifyOnNetworkStatusChange: true });
  return <Text testID="probe">{error ? 'error' : String(data?.accounts.length ?? 'loading')}</Text>;
}

/** Hands the connectivity API to the test, outside of rendering. */
type Holder = { current?: Connectivity };
const capture = (into: Holder) => (value: Connectivity) => {
  into.current = value;
};
function Capture({ onValue }: { onValue: (value: Connectivity) => void }) {
  const connectivity = useConnectivity();
  useEffect(() => {
    onValue(connectivity);
  });
  return null;
}

const recoverOf = (from: { current?: Connectivity }) => () =>
  from.current?.recover() ?? Promise.resolve();

function StatusProbe() {
  const { status, recoveries } = useConnectivity();
  return <Text testID="status">{`${status}:${recoveries}`}</Text>;
}

function mount(server: FakeServer, store: ConnectivityStore, children: React.ReactNode) {
  return render(
    <ApolloProvider client={server.client}>
      <ConnectivityProvider client={server.client} store={store}>
        {children}
      </ConnectivityProvider>
    </ApolloProvider>,
  );
}

/** Captures what the provider registers with AppState, so a test can play "back to foreground". */
function captureAppState() {
  let listener: ((state: AppStateStatus) => void) | undefined;
  const remove = jest.fn();
  // The app is in the foreground when the provider mounts, as it is in real life.
  (AppState as { currentState: unknown }).currentState = 'active';
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    listener = handler as (state: AppStateStatus) => void;
    return { remove };
  });
  return {
    remove,
    emit: (state: AppStateStatus) => act(() => listener?.(state)),
  };
}

const originalAppState = AppState.currentState;
afterEach(() => {
  jest.restoreAllMocks();
  (AppState as { currentState: unknown }).currentState = originalAppState;
});

describe('useConnectivity without a provider', () => {
  it('is inert: online, and there is nothing to recover', async () => {
    const seen: { current?: Connectivity } = {};
    await render(<Capture onValue={capture(seen)} />);

    expect(seen.current?.status).toBe('online');
    await expect(seen.current?.recover()).resolves.toBeUndefined();
  });
});

describe('ConnectivityProvider: recover()', () => {
  it('asks again for what is on screen, and does not probe when something is already asking', async () => {
    const server = createFakeServer({ Accounts: () => ({ data: { accounts: [account] } }) });
    const store = createConnectivityStore();
    const grabbed: { current?: Connectivity } = {};
    const recover = recoverOf(grabbed);
    await mount(
      server,
      store,
      <>
        <AccountsProbe />
        <Capture onValue={capture(grabbed)} />
      </>,
    );
    await screen.findByText('1');
    expect(server.callsOf('Accounts')).toHaveLength(1);

    await act(() => recover());

    expect(server.callsOf('Accounts')).toHaveLength(2); // refetched once, not probed on top
    expect(store.getSnapshot().recoveries).toBe(1);
  });

  it('probes the API when nothing on screen asks the server, so the outcome is still learnt', async () => {
    const server = createFakeServer({ Accounts: () => ({ data: { accounts: [account] } }) });
    const store = createConnectivityStore();
    const grabbed: { current?: Connectivity } = {};
    const recover = recoverOf(grabbed);
    await mount(server, store, <Capture onValue={capture(grabbed)} />);

    await act(() => recover());

    expect(server.callsOf('Accounts')).toHaveLength(1);
  });

  it('never rejects, even when the server cannot be reached', async () => {
    const server = createFakeServer({
      Accounts: () => {
        throw new TypeError('Network request failed');
      },
    });
    const store = createConnectivityStore();
    const grabbed: { current?: Connectivity } = {};
    const recover = recoverOf(grabbed);
    await mount(server, store, <Capture onValue={capture(grabbed)} />);

    await expect(act(() => recover())).resolves.toBeUndefined();
  });
});

describe('useOnRecovery: loads that are not Apollo queries', () => {
  function Reloader({ onReload }: { onReload: () => void }) {
    useOnRecovery(onReload);
    return null;
  }

  it('does not run on mount, and runs once per recovery request', async () => {
    const server = createFakeServer({});
    const store = createConnectivityStore();
    const onReload = jest.fn();
    await mount(server, store, <Reloader onReload={onReload} />);
    expect(onReload).not.toHaveBeenCalled();

    await act(() => store.requestRecovery());
    expect(onReload).toHaveBeenCalledTimes(1);
    await act(() => store.requestRecovery());
    expect(onReload).toHaveBeenCalledTimes(2);
  });

  it('is not triggered by a change of status alone', async () => {
    const server = createFakeServer({});
    const store = createConnectivityStore();
    const onReload = jest.fn();
    await mount(server, store, <Reloader onReload={onReload} />);

    await act(() => store.report('offline'));
    await act(() => store.report('online'));

    expect(onReload).not.toHaveBeenCalled();
  });

  it('calls the latest reload function, not the one from the first render', async () => {
    const server = createFakeServer({});
    const store = createConnectivityStore();
    const first = jest.fn();
    const second = jest.fn();
    const view = await mount(server, store, <Reloader onReload={first} />);
    await view.rerender(
      <ApolloProvider client={server.client}>
        <ConnectivityProvider client={server.client} store={store}>
          <Reloader onReload={second} />
        </ConnectivityProvider>
      </ApolloProvider>,
    );

    await act(() => store.requestRecovery());

    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
  });
});

describe('ConnectivityProvider: back to the foreground', () => {
  async function setUp(initial: 'online' | 'offline') {
    const appState = captureAppState();
    const server = createFakeServer({ Accounts: () => ({ data: { accounts: [account] } }) });
    const store = createConnectivityStore();
    store.report(initial);
    await mount(
      server,
      store,
      <>
        <AccountsProbe />
        <StatusProbe />
      </>,
    );
    await screen.findByText('1');
    return { appState, server, store };
  }

  it('recovers when the app comes back after the last attempt to reach the API failed', async () => {
    const { appState, server } = await setUp('offline');

    await appState.emit('background');
    await appState.emit('active');

    await waitFor(() => expect(server.callsOf('Accounts')).toHaveLength(2));
  });

  it('also recovers when it comes back through "inactive"', async () => {
    const { appState, server } = await setUp('offline');

    await appState.emit('inactive');
    await appState.emit('active');

    await waitFor(() => expect(server.callsOf('Accounts')).toHaveLength(2));
  });

  it('does nothing when the last attempt had worked: no needless traffic', async () => {
    const { appState, server } = await setUp('online');

    await appState.emit('background');
    await appState.emit('active');

    expect(server.callsOf('Accounts')).toHaveLength(1);
  });

  it('does not recover on a change that is not "returning to the foreground"', async () => {
    const { appState, server } = await setUp('offline');

    await appState.emit('background'); // going away
    await appState.emit('inactive');

    expect(server.callsOf('Accounts')).toHaveLength(1);
  });

  it('ignores an "active" event when the app never went away', async () => {
    const { appState, server } = await setUp('offline');

    await appState.emit('active');

    expect(server.callsOf('Accounts')).toHaveLength(1);
  });

  it('stops listening when the provider goes away', async () => {
    const appState = captureAppState();
    const server = createFakeServer({});
    const view = await mount(server, createConnectivityStore(), <StatusProbe />);

    await view.unmount();

    expect(appState.remove).toHaveBeenCalledTimes(1);
  });
});

describe('ConnectivityBanner', () => {
  it('is not there while the API is reachable', async () => {
    const server = createFakeServer({});
    await mount(server, createConnectivityStore(), <ConnectivityBanner />);

    expect(screen.queryByText(/Sin conexión con el servidor/)).toBeNull();
  });

  it('appears when an attempt fails, says the data may be out of date, and goes when one works', async () => {
    const server = createFakeServer({});
    const store = createConnectivityStore();
    await mount(server, store, <ConnectivityBanner />);

    await act(() => store.report('offline'));
    expect(
      screen.getByText('Sin conexión con el servidor. Los datos mostrados pueden no estar al día.'),
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reintentar' })).toBeTruthy();

    await act(() => store.report('online'));
    expect(screen.queryByText(/Sin conexión con el servidor/)).toBeNull();
  });

  it('"Reintentar" recovers once, however many times it is tapped while it works', async () => {
    let finish!: () => void;
    const gate = new Promise<void>((resolve) => {
      finish = resolve;
    });
    let calls = 0;
    const server = createFakeServer({
      Accounts: async () => {
        calls++;
        await gate;
        return { data: { accounts: [account] } };
      },
    });
    const store = createConnectivityStore();
    store.report('offline');
    await mount(server, store, <ConnectivityBanner />);

    const retry = screen.getByRole('button', { name: 'Reintentar' });
    await fireEvent.press(retry);
    await fireEvent.press(retry);
    await fireEvent.press(retry);
    expect(calls).toBe(1);
    expect(store.getSnapshot().recoveries).toBe(1);

    finish();
    await waitFor(() => expect(store.getSnapshot().recoveries).toBe(1));
  });
});
