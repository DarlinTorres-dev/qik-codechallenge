import { type ApolloClient, ApolloLink, execute } from '@apollo/client';
import { Observable, of } from 'rxjs';
import { classifyError } from '../api/errors';
import { createApolloClient } from '../api/apollo-client';
import { ACCOUNTS_QUERY, RECORD_TRANSACTION_MUTATION } from '../api/operations';
import { createConnectivityStore } from './connectivity-store';
import { createTimeoutLink, REQUEST_TIMEOUT_MS, RequestTimeoutError } from './links';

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

function reply(body: unknown, status = 200): Response {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: () => Promise.resolve(text),
    json: () => Promise.resolve(JSON.parse(text) as unknown),
  } as unknown as Response;
}

const okAccounts = () => reply({ data: { accounts: [account] } });

/** A fetch that never answers by itself, and honours the abort signal like the real one. */
function hangingFetch() {
  const signals: AbortSignal[] = [];
  const fetchImpl = jest.fn(
    (_url: string, init: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init.signal as AbortSignal;
        signals.push(signal);
        signal.addEventListener('abort', () =>
          reject(Object.assign(new Error('Aborted'), { name: 'AbortError' })),
        );
      }),
  );
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls: fetchImpl, signals };
}

/** A fetch whose answer the test releases by hand, and which IGNORES the abort signal. */
function deferredFetch() {
  let release!: (response: Response) => void;
  const fetchImpl = jest.fn(
    () =>
      new Promise<Response>((resolve) => {
        release = resolve;
      }),
  );
  return {
    fetchImpl: fetchImpl as unknown as typeof fetch,
    calls: fetchImpl,
    release: (r: Response) => release(r),
  };
}

function setup(fetchImpl: typeof fetch, timeoutMs?: number) {
  const connectivity = createConnectivityStore();
  const client = createApolloClient({
    url: 'http://api.test/graphql',
    accessToken: 'jwt',
    onUnauthenticated: jest.fn(),
    fetchImpl,
    connectivity,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });
  return { client, connectivity };
}

/** Starts a query and keeps its outcome, so a timeout can be awaited without an unhandled rejection. */
function startQuery(client: ReturnType<typeof setup>['client']) {
  const outcome: { error?: unknown; data?: unknown } = {};
  const done = client.query({ query: ACCOUNTS_QUERY, fetchPolicy: 'network-only' }).then(
    (result) => {
      outcome.data = result.data;
    },
    (error: unknown) => {
      outcome.error = error;
    },
  );
  return { outcome, done };
}

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('the request timeout', () => {
  it('is 15 seconds', () => {
    expect(REQUEST_TIMEOUT_MS).toBe(15_000);
  });

  it('gives up exactly at the deadline, not before', async () => {
    const { fetchImpl } = hangingFetch();
    const { client } = setup(fetchImpl);
    const { outcome, done } = startQuery(client);

    await jest.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS - 1);
    expect(outcome.error).toBeUndefined();
    await jest.advanceTimersByTimeAsync(1);
    await done;

    expect(outcome.error).toBeInstanceOf(RequestTimeoutError);
  });

  it('is a NETWORK failure (a failure to communicate)', async () => {
    const { fetchImpl } = hangingFetch();
    const { client } = setup(fetchImpl, 1000);
    const { outcome, done } = startQuery(client);

    await jest.advanceTimersByTimeAsync(1000);
    await done;

    expect(classifyError(outcome.error)).toBe('NETWORK');
  });

  it('cancels the request in flight', async () => {
    const { fetchImpl, signals } = hangingFetch();
    const { client } = setup(fetchImpl, 1000);
    const { done } = startQuery(client);
    await jest.advanceTimersByTimeAsync(0);
    expect(signals[0]?.aborted).toBe(false);

    await jest.advanceTimersByTimeAsync(1000);
    await done;

    expect(signals[0]?.aborted).toBe(true);
  });

  it('never sends the request again: one fetch, however long we wait', async () => {
    const { fetchImpl, calls } = hangingFetch();
    const { client } = setup(fetchImpl, 1000);
    const { done } = startQuery(client);

    await jest.advanceTimersByTimeAsync(60_000);
    await done;

    expect(calls).toHaveBeenCalledTimes(1);
  });

  it('does not send a timed-out WRITE again either', async () => {
    const { fetchImpl, calls } = hangingFetch();
    const { client } = setup(fetchImpl, 1000);
    const outcome: { error?: unknown } = {};
    const done = client
      .mutate({
        mutation: RECORD_TRANSACTION_MUTATION,
        variables: {
          input: {
            accountId: 'a1',
            type: 'CREDIT',
            amount: '10.00',
            idempotencyKey: 'key-0000-0001',
          },
        },
      })
      .catch((error: unknown) => {
        outcome.error = error;
      });

    await jest.advanceTimersByTimeAsync(60_000);
    await done;

    expect(calls).toHaveBeenCalledTimes(1);
    expect(outcome.error).toBeInstanceOf(RequestTimeoutError);
  });

  it('ignores an answer that arrives after the deadline: no late update', async () => {
    const { fetchImpl, release } = deferredFetch();
    const { client, connectivity } = setup(fetchImpl, 1000);
    const { outcome, done } = startQuery(client);

    await jest.advanceTimersByTimeAsync(1000);
    await done;
    expect(connectivity.getSnapshot().status).toBe('offline');

    release(okAccounts()); // too late
    await jest.advanceTimersByTimeAsync(0);

    expect(outcome.data).toBeUndefined();
    expect(client.readQuery({ query: ACCOUNTS_QUERY })).toBeNull(); // nothing reached the cache
    expect(connectivity.getSnapshot().status).toBe('offline'); // and it did not flip the status
  });

  describe('the link on its own (no other timer can hide a leak)', () => {
    const op = { query: ACCOUNTS_QUERY } as const;
    const client = {} as ApolloClient; // the links under test never use it
    const terminating = (observable: () => Observable<ApolloLink.Result>) =>
      ApolloLink.from([createTimeoutLink(1000), new ApolloLink(() => observable())]);

    it('clears its timer once the request is answered', async () => {
      const link = terminating(() => of({ data: { accounts: [] } } as ApolloLink.Result));
      const results: unknown[] = [];

      execute(link, op, { client }).subscribe({ next: (r) => results.push(r) });
      await jest.advanceTimersByTimeAsync(0);

      expect(results).toHaveLength(1);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('clears its timer when the request fails', async () => {
      const link = terminating(
        () =>
          new Observable<ApolloLink.Result>((subscriber) => subscriber.error(new TypeError('x'))),
      );
      const errors: unknown[] = [];

      execute(link, op, { client }).subscribe({ error: (e: unknown) => errors.push(e) });
      await jest.advanceTimersByTimeAsync(0);

      expect(errors).toHaveLength(1);
      expect(jest.getTimerCount()).toBe(0);
    });

    it('clears its timer, and aborts the request, when the caller cancels', async () => {
      let aborted = false;
      const link = terminating(
        () =>
          new Observable<ApolloLink.Result>(() => () => {
            aborted = true;
          }),
      );
      const errors: unknown[] = [];

      const subscription = execute(link, op, { client }).subscribe({
        error: (e: unknown) => errors.push(e),
      });
      expect(jest.getTimerCount()).toBe(1);
      subscription.unsubscribe();
      expect(jest.getTimerCount()).toBe(0); // gone at once, not merely harmless when it fires
      await jest.advanceTimersByTimeAsync(5000);

      expect(jest.getTimerCount()).toBe(0);
      expect(aborted).toBe(true);
      expect(errors).toEqual([]); // cancelled on purpose: no timeout error afterwards
    });

    it('reports the timeout once, then drops whatever the cancelled request says', async () => {
      let emit!: (result: ApolloLink.Result) => void;
      const link = terminating(
        () =>
          new Observable<ApolloLink.Result>((subscriber) => {
            emit = (result) => subscriber.next(result);
          }),
      );
      const events: string[] = [];

      execute(link, op, { client }).subscribe({
        next: () => events.push('next'),
        error: (e: unknown) => events.push(e instanceof RequestTimeoutError ? 'timeout' : 'error'),
        complete: () => events.push('complete'),
      });
      await jest.advanceTimersByTimeAsync(1000);
      emit({ data: { accounts: [] } } as ApolloLink.Result);
      await jest.advanceTimersByTimeAsync(5000);

      expect(events).toEqual(['timeout']);
    });
  });
});

describe('what the connectivity status records', () => {
  it('goes offline when the fetch fails (no connection)', async () => {
    const { client, connectivity } = setup(
      jest
        .fn()
        .mockRejectedValue(new TypeError('Network request failed')) as unknown as typeof fetch,
    );

    await client.query({ query: ACCOUNTS_QUERY }).catch(() => undefined);

    expect(connectivity.getSnapshot().status).toBe('offline');
  });

  it('goes back online as soon as a request is answered', async () => {
    const fetchImpl = jest
      .fn()
      .mockRejectedValueOnce(new TypeError('Network request failed'))
      .mockResolvedValueOnce(okAccounts());
    const { client, connectivity } = setup(fetchImpl as unknown as typeof fetch);

    await client.query({ query: ACCOUNTS_QUERY }).catch(() => undefined);
    expect(connectivity.getSnapshot().status).toBe('offline');
    await client.query({ query: ACCOUNTS_QUERY, fetchPolicy: 'network-only' });

    expect(connectivity.getSnapshot().status).toBe('online');
  });

  it('a GraphQL error is an ANSWER: the server was reached', async () => {
    const body = { data: null, errors: [{ message: 'x', extensions: { code: 'NOT_FOUND' } }] };
    const { client, connectivity } = setup(
      jest.fn().mockResolvedValue(reply(body)) as unknown as typeof fetch,
    );
    connectivity.report('offline');

    await client.query({ query: ACCOUNTS_QUERY }).catch(() => undefined);

    expect(connectivity.getSnapshot().status).toBe('online');
  });

  it.each([500, 502, 503])(
    'an HTTP %i is an answer too: reachable, but classified SERVER',
    async (status) => {
      const { client, connectivity } = setup(
        jest.fn().mockResolvedValue(reply('Bad gateway', status)) as unknown as typeof fetch,
      );
      connectivity.report('offline');
      const { outcome, done } = startQuery(client);

      await done;

      expect(classifyError(outcome.error)).toBe('SERVER');
      expect(connectivity.getSnapshot().status).toBe('online');
    },
  );

  it('an unreadable body is an answer: reachable, classified SERVER', async () => {
    const { client, connectivity } = setup(
      jest.fn().mockResolvedValue(reply('<html>wifi login</html>')) as unknown as typeof fetch,
    );
    const { outcome, done } = startQuery(client);

    await done;

    expect(classifyError(outcome.error)).toBe('SERVER');
    expect(connectivity.getSnapshot().status).toBe('online');
  });

  it('a request cancelled on purpose says nothing about the connection', async () => {
    const { fetchImpl } = hangingFetch();
    const { client, connectivity } = setup(fetchImpl);
    connectivity.report('offline');
    const listener = jest.fn();
    connectivity.subscribe(listener);

    const subscription = client
      .watchQuery({ query: ACCOUNTS_QUERY })
      .subscribe({ error: () => undefined });
    await jest.advanceTimersByTimeAsync(0);
    subscription.unsubscribe();
    await jest.advanceTimersByTimeAsync(0);

    expect(listener).not.toHaveBeenCalled();
    expect(connectivity.getSnapshot().status).toBe('offline');
  });

  it('does nothing without a request: the status only follows what is asked of the server', async () => {
    const { connectivity } = setup(jest.fn() as unknown as typeof fetch);

    await jest.advanceTimersByTimeAsync(10 * 60_000);

    expect(connectivity.getSnapshot()).toEqual({ status: 'online', recoveries: 0 });
  });
});

describe('createApolloClient without a connectivity store', () => {
  it('still works (and still times out)', async () => {
    const { fetchImpl } = hangingFetch();
    const client = createApolloClient({
      url: 'http://api.test/graphql',
      accessToken: 'jwt',
      onUnauthenticated: jest.fn(),
      fetchImpl,
      timeoutMs: 500,
    });
    const { outcome, done } = startQuery(client);

    await jest.advanceTimersByTimeAsync(500);
    await done;

    expect(outcome.error).toBeInstanceOf(RequestTimeoutError);
  });
});
