import { createApolloClient } from './apollo-client';
import { ACCOUNTS_QUERY } from './operations';

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    text: () => Promise.resolve(JSON.stringify(body)),
    json: () => Promise.resolve(body),
  } as unknown as Response;
}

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

describe('createApolloClient', () => {
  it('sends the session token as a Bearer header and returns the data', async () => {
    const fetchImpl = jest.fn().mockResolvedValue(jsonResponse({ data: { accounts: [account] } }));
    const client = createApolloClient({
      url: 'http://api.test/graphql',
      accessToken: 'jwt-abc',
      onUnauthenticated: jest.fn(),
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    const result = await client.query({ query: ACCOUNTS_QUERY });

    expect(result.data?.accounts[0]?.balance).toBe('10.50');
    const [url, init] = fetchImpl.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/graphql');
    expect(new Headers(init.headers).get('authorization')).toBe('Bearer jwt-abc');
  });

  it('reports UNAUTHENTICATED so the app can sign the user out', async () => {
    const onUnauthenticated = jest.fn();
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({
        data: null,
        errors: [{ message: 'Unauthorized', extensions: { code: 'UNAUTHENTICATED' } }],
      }),
    );
    const client = createApolloClient({
      url: 'http://api.test/graphql',
      accessToken: 'expired',
      onUnauthenticated,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await client.query({ query: ACCOUNTS_QUERY, errorPolicy: 'all' });

    expect(onUnauthenticated).toHaveBeenCalledTimes(1);
  });

  it('does NOT sign the user out for other errors', async () => {
    const onUnauthenticated = jest.fn();
    const fetchImpl = jest.fn().mockResolvedValue(
      jsonResponse({
        data: null,
        errors: [{ message: 'nope', extensions: { code: 'NOT_FOUND' } }],
      }),
    );
    const client = createApolloClient({
      url: 'http://api.test/graphql',
      accessToken: 'jwt',
      onUnauthenticated,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    await client.query({ query: ACCOUNTS_QUERY, errorPolicy: 'all' });

    expect(onUnauthenticated).not.toHaveBeenCalled();
  });

  it('keeps each session in its own cache: nothing leaks between users', async () => {
    const make = (token: string, balance: string) =>
      createApolloClient({
        url: 'http://api.test/graphql',
        accessToken: token,
        onUnauthenticated: jest.fn(),
        fetchImpl: jest
          .fn()
          .mockResolvedValue(
            jsonResponse({ data: { accounts: [{ ...account, balance }] } }),
          ) as unknown as typeof fetch,
      });
    const first = make('token-a', '1.00');
    const second = make('token-b', '2.00');

    await first.query({ query: ACCOUNTS_QUERY });

    expect(second.readQuery({ query: ACCOUNTS_QUERY })).toBeNull();
  });
});
