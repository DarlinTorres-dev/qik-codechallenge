import { MockLink } from '@apollo/client/testing';
import { ApolloProvider } from '@apollo/client/react';
import { ApolloClient, InMemoryCache } from '@apollo/client';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ACCOUNTS_QUERY } from '../api/operations';
import * as AuthContext from '../auth/AuthContext';
import type { Account } from '../domain/types';
import { AccountsScreen } from './AccountsScreen';

const accounts: Account[] = [
  {
    id: 'a1',
    accountNumber: '123456789012',
    name: 'Cuenta principal',
    type: 'SAVINGS',
    currency: 'DOP',
    balance: '1500.5',
    status: 'ACTIVE',
  },
  {
    id: 'a2',
    accountNumber: '210987654321',
    name: 'Dólares',
    type: 'CHECKING',
    currency: 'USD',
    balance: '0',
    status: 'ACTIVE',
  },
];

const signOut = jest.fn().mockResolvedValue(undefined);

function mount(mocks: MockLink.MockedResponse[]) {
  jest.spyOn(AuthContext, 'useAuth').mockReturnValue({
    status: 'signedIn',
    session: {
      accessToken: 't',
      expiresAt: Number.MAX_SAFE_INTEGER,
      user: { id: 'u1', email: 'ana@example.com', fullName: 'Ana Pérez' },
    },
    signIn: jest.fn(),
    signUp: jest.fn(),
    signOut,
  });
  const client = new ApolloClient({ cache: new InMemoryCache(), link: new MockLink(mocks) });
  return render(
    <ApolloProvider client={client}>
      <AccountsScreen navigation={navigation as never} route={{ key: 'a', name: 'Accounts' }} />
    </ApolloProvider>,
  );
}

const navigation = { navigate: jest.fn() };

const withTypename = (list: Account[]) => list.map((a) => ({ ...a, __typename: 'AccountDto' }));

afterEach(() => {
  jest.restoreAllMocks();
  signOut.mockClear();
  navigation.navigate.mockClear();
});

describe('AccountsScreen', () => {
  it('greets the user and shows loading, then every account with exact formatted balances', async () => {
    await mount([
      {
        request: { query: ACCOUNTS_QUERY },
        result: { data: { accounts: withTypename(accounts) } },
      },
    ]);

    expect(screen.getByText('Hola, Ana Pérez')).toBeTruthy();
    expect(screen.getByLabelText('Cargando cuentas')).toBeTruthy();
    expect(await screen.findByText('Cuenta principal')).toBeTruthy();
    expect(screen.getByText('RD$ 1,500.50')).toBeTruthy();
    expect(screen.getByText('US$ 0.00')).toBeTruthy();
    expect(screen.getByText('Ahorros · 123456789012')).toBeTruthy();
    expect(screen.getByText('Corriente · 210987654321')).toBeTruthy();
  });

  it('shows an empty state when there are no accounts', async () => {
    await mount([{ request: { query: ACCOUNTS_QUERY }, result: { data: { accounts: [] } } }]);

    expect(await screen.findByText('Aún no tienes cuentas.')).toBeTruthy();
  });

  it('shows a clear error, without server details, and retries on demand', async () => {
    await mount([
      {
        request: { query: ACCOUNTS_QUERY },
        error: new Error('connect ECONNREFUSED 10.0.0.1:3000'),
      },
      {
        request: { query: ACCOUNTS_QUERY },
        result: { data: { accounts: withTypename(accounts) } },
      },
    ]);

    expect(await screen.findByText('No se pudieron cargar tus cuentas.')).toBeTruthy();
    expect(screen.queryByText(/ECONNREFUSED/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('Cuenta principal')).toBeTruthy();
  });

  it('signs out from the header button', async () => {
    await mount([{ request: { query: ACCOUNTS_QUERY }, result: { data: { accounts: [] } } }]);

    await fireEvent.press(screen.getByRole('button', { name: 'Cerrar sesión' }));

    expect(signOut).toHaveBeenCalled();
  });

  it('opens the detail of the tapped account', async () => {
    await mount([
      {
        request: { query: ACCOUNTS_QUERY },
        result: { data: { accounts: withTypename(accounts) } },
      },
    ]);

    await fireEvent.press(await screen.findByText('Dólares'));

    expect(navigation.navigate).toHaveBeenCalledWith('AccountDetail', { accountId: 'a2' });
  });

  it('opens the form to create an account', async () => {
    await mount([{ request: { query: ACCOUNTS_QUERY }, result: { data: { accounts: [] } } }]);

    await fireEvent.press(screen.getByRole('button', { name: 'Nueva cuenta' }));

    expect(navigation.navigate).toHaveBeenCalledWith('CreateAccount');
  });
});
