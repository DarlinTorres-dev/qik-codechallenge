import { createConnectivityStore } from './connectivity-store';

describe('connectivity store', () => {
  it('starts online: nothing has failed yet', () => {
    expect(createConnectivityStore().getSnapshot()).toEqual({ status: 'online', recoveries: 0 });
  });

  it('records the outcome of the last communication, whichever it is', () => {
    const store = createConnectivityStore();

    store.report('offline');
    expect(store.getSnapshot().status).toBe('offline');
    store.report('online');
    expect(store.getSnapshot().status).toBe('online');
  });

  it('notifies listeners only when the status really changes', () => {
    const store = createConnectivityStore();
    const listener = jest.fn();
    store.subscribe(listener);

    store.report('online'); // already online
    expect(listener).not.toHaveBeenCalled();
    store.report('offline');
    store.report('offline'); // already offline
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('hands out a new snapshot on each change (what lets React notice) and the same one otherwise', () => {
    const store = createConnectivityStore();
    const before = store.getSnapshot();

    store.report('online');
    expect(store.getSnapshot()).toBe(before);
    store.report('offline');
    expect(store.getSnapshot()).not.toBe(before);
  });

  it('counts recovery requests without touching the status', () => {
    const store = createConnectivityStore();
    store.report('offline');
    const listener = jest.fn();
    store.subscribe(listener);

    store.requestRecovery();
    store.requestRecovery();

    expect(store.getSnapshot()).toEqual({ status: 'offline', recoveries: 2 });
    expect(listener).toHaveBeenCalledTimes(2);
  });

  it('stops notifying a listener that unsubscribed', () => {
    const store = createConnectivityStore();
    const listener = jest.fn();
    const unsubscribe = store.subscribe(listener);

    unsubscribe();
    store.report('offline');

    expect(listener).not.toHaveBeenCalled();
  });
});
