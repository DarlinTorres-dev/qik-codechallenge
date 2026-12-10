import type { ApolloClient } from '@apollo/client';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import { AppState } from 'react-native';
import { ACCOUNTS_QUERY } from '../api/operations';
import type { ConnectivityStatus, ConnectivityStore } from './connectivity-store';

export interface Connectivity {
  /** The outcome of the last communication with the API (see `ConnectivityStatus`). */
  status: ConnectivityStatus;
  /** Bumped on every recovery request, for loads that do not go through an Apollo query. */
  recoveries: number;
  /** Loads the data on screen again. Resolves once the attempt is over; never rejects. */
  recover: () => Promise<void>;
}

/** Without a provider (a screen rendered on its own) there is nothing to recover from. */
const INERT: Connectivity = {
  status: 'online',
  recoveries: 0,
  recover: () => Promise.resolve(),
};

const ConnectivityContext = createContext<Connectivity>(INERT);

export function useConnectivity(): Connectivity {
  return useContext(ConnectivityContext);
}

/**
 * Runs `reload` each time a recovery is requested, but not on mount. For data loaded outside
 * Apollo's queries, which `refetchQueries` cannot reach.
 */
export function useOnRecovery(reload: () => void): void {
  const { recoveries } = useConnectivity();
  const latest = useRef(reload);
  const seen = useRef(recoveries);
  useEffect(() => {
    latest.current = reload;
  });
  useEffect(() => {
    if (seen.current !== recoveries) {
      seen.current = recoveries;
      latest.current();
    }
  }, [recoveries]);
}

interface ProviderProps {
  client: ApolloClient;
  store: ConnectivityStore;
  children: ReactNode;
}

/**
 * Makes the connectivity of ONE session available to its screens, and recovers when asked: from
 * the "Reintentar" button, or when the app returns to the foreground while the last attempt
 * to reach the API had failed.
 */
export function ConnectivityProvider({ client, store, children }: ProviderProps) {
  const snapshot = useSyncExternalStore(store.subscribe, store.getSnapshot);

  const recover = useCallback(async (): Promise<void> => {
    store.requestRecovery();
    try {
      const refetch = client.refetchQueries({ include: 'active' });
      if (refetch.queries.length === 0) {
        // Nothing on screen asks the server (a form, say): ask something small, so the outcome
        // still tells us whether the API can be reached again.
        await client.query({ query: ACCOUNTS_QUERY, fetchPolicy: 'network-only' });
      } else {
        await refetch;
      }
    } catch {
      // A failure is already recorded by the connectivity link, and shown by each screen.
    }
  }, [client, store]);

  // Back to the foreground after the connection was lost: try again without waiting to be asked.
  const status = snapshot.status;
  const latest = useRef({ status, recover });
  useEffect(() => {
    latest.current = { status, recover };
  });
  useEffect(() => {
    let previous = AppState.currentState;
    const subscription = AppState.addEventListener('change', (next) => {
      const returned = previous !== 'active' && next === 'active';
      previous = next;
      if (returned && latest.current.status === 'offline') {
        void latest.current.recover();
      }
    });
    return () => subscription.remove();
  }, []);

  const value = useMemo<Connectivity>(
    () => ({ status, recoveries: snapshot.recoveries, recover }),
    [status, snapshot.recoveries, recover],
  );
  return <ConnectivityContext.Provider value={value}>{children}</ConnectivityContext.Provider>;
}
