/**
 * What the app knows about reaching the API: the outcome of the LAST communication it had with it.
 *
 * This is not a live connection monitor. With no requests in flight nothing is measured, so the
 * status only changes when a request finishes (or fails). `offline` means "the last attempt could
 * not reach the server"; `online` means "the server answered the last time we asked".
 */
export type ConnectivityStatus = 'online' | 'offline';

export interface ConnectivitySnapshot {
  status: ConnectivityStatus;
  /** Bumped each time a recovery is requested ("Reintentar", back to the foreground). */
  recoveries: number;
}

export interface ConnectivityStore {
  getSnapshot: () => ConnectivitySnapshot;
  subscribe: (listener: () => void) => () => void;
  /** Records the outcome of a communication. Repeating the current status changes nothing. */
  report: (status: ConnectivityStatus) => void;
  /** Tells whoever loads data outside Apollo's queries (the movements list) to load it again. */
  requestRecovery: () => void;
}

/** One per signed-in session, like the Apollo client it watches. */
export function createConnectivityStore(): ConnectivityStore {
  let snapshot: ConnectivitySnapshot = { status: 'online', recoveries: 0 };
  const listeners = new Set<() => void>();

  const set = (next: ConnectivitySnapshot) => {
    snapshot = next; // a new object each time: that is what lets React see the change
    listeners.forEach((listener) => listener());
  };

  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    report: (status) => {
      if (status !== snapshot.status) {
        set({ ...snapshot, status });
      }
    },
    requestRecovery: () => set({ ...snapshot, recoveries: snapshot.recoveries + 1 }),
  };
}
