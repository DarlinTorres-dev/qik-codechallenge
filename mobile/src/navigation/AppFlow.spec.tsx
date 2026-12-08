import { ApolloProvider } from '@apollo/client/react';
import { NavigationContainer } from '@react-navigation/native';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as AuthContext from '../auth/AuthContext';
import { createFakeServer, graphQlFailure } from '../testing/fake-server';
import { SignedInNavigator } from './RootNavigator';

let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, '0')}`),
}));

/**
 * End-to-end through the REAL navigator, screens and Apollo client, against an in-memory ledger.
 * What matters here is what no single-screen test can show: after a write, every screen that
 * displays the data is up to date.
 */
interface Entry {
  id: string;
  type: 'CREDIT' | 'DEBIT';
  amount: string;
  balanceAfter: string;
  createdAt: string;
}

function createLedger() {
  const accounts = [
    {
      __typename: 'AccountDto',
      id: 'a1',
      accountNumber: '123456789012',
      name: 'Cuenta principal',
      type: 'SAVINGS',
      currency: 'DOP',
      balance: '0.00',
      status: 'ACTIVE',
    },
  ];
  const entries: Entry[] = [];

  const summary = () => {
    const credits = entries
      .filter((e) => e.type === 'CREDIT')
      .reduce((n, e) => n + Number(e.amount), 0);
    const debits = entries
      .filter((e) => e.type === 'DEBIT')
      .reduce((n, e) => n + Number(e.amount), 0);
    return {
      __typename: 'BalanceSummaryDto',
      accountId: 'a1',
      currency: 'DOP',
      balance: (credits - debits).toFixed(2),
      totalCredits: credits.toFixed(2),
      totalDebits: debits.toFixed(2),
      transactionCount: entries.length,
    };
  };

  return createFakeServer({
    Accounts: () => ({
      data: { accounts: accounts.map((a) => ({ ...a, balance: summary().balance })) },
    }),
    AccountDetail: () => ({
      data: {
        account: { ...accounts[0], balance: summary().balance },
        balanceSummary: summary(),
      },
    }),
    Transactions: () => ({
      data: {
        transactions: {
          __typename: 'TransactionPageDto',
          items: [...entries]
            .reverse()
            .map((e) => ({ __typename: 'TransactionDto', description: null, ...e })),
          totalCount: entries.length,
          page: 1,
          pageSize: 20,
          hasNextPage: false,
        },
      },
    }),
    RecordTransaction: (variables) => {
      const input = (variables as { input: { type: 'CREDIT' | 'DEBIT'; amount: string } }).input;
      const before = Number(summary().balance);
      if (input.type === 'DEBIT' && Number(input.amount) > before) {
        return graphQlFailure('INSUFFICIENT_FUNDS');
      }
      const balanceAfter = (
        input.type === 'CREDIT' ? before + Number(input.amount) : before - Number(input.amount)
      ).toFixed(2);
      const entry: Entry = {
        id: `t${entries.length + 1}`,
        type: input.type,
        amount: Number(input.amount).toFixed(2),
        balanceAfter,
        createdAt: new Date(2026, 11, 7, 10, 0).toISOString(),
      };
      entries.push(entry);
      return {
        data: {
          recordTransaction: {
            __typename: 'TransactionDto',
            accountId: 'a1',
            description: null,
            ...entry,
          },
        },
      };
    },
    CreateAccount: (variables) => {
      const input = (variables as { input: { name: string; type: string; currency: string } })
        .input;
      const created = {
        __typename: 'AccountDto',
        id: `a${accounts.length + 1}`,
        accountNumber: '210987654321',
        balance: '0.00',
        status: 'ACTIVE',
        ...input,
      };
      accounts.push(created as (typeof accounts)[number]);
      return { data: { createAccount: created } };
    },
  });
}

const signOut = jest.fn().mockResolvedValue(undefined);

async function openApp(server = createLedger()) {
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
  await render(
    <ApolloProvider client={server.client}>
      <NavigationContainer>
        <SignedInNavigator />
      </NavigationContainer>
    </ApolloProvider>,
  );
  return server;
}

beforeEach(() => {
  mockUuid = 0;
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('signed-in app flow (real navigator, in-memory ledger)', () => {
  it('after recording a credit, the detail shows the new balance and entry, and the list is refreshed', async () => {
    const server = await openApp();
    expect(await screen.findByText('RD$ 0.00')).toBeTruthy();

    await fireEvent.press(screen.getByText('Cuenta principal'));
    expect(await screen.findByText('Esta cuenta aún no tiene movimientos.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Nueva transacción' }));
    await fireEvent.changeText(await screen.findByLabelText('Monto (DOP)'), '250.5');
    await fireEvent.press(screen.getByRole('button', { name: 'Registrar crédito' }));

    expect(await screen.findByText('+ RD$ 250.50')).toBeTruthy(); // the new entry, back on the detail
    expect(screen.getAllByText('RD$ 250.50').length).toBeGreaterThan(0); // balance and totals
    expect(screen.getByText('1 movimiento')).toBeTruthy();
    await waitFor(() => expect(server.callsOf('Accounts').length).toBeGreaterThanOrEqual(2));
    expect(server.callsOf('RecordTransaction')).toHaveLength(1);
  });

  it('a debit larger than the balance is refused, shows why, and changes nothing', async () => {
    const server = await openApp();
    await fireEvent.press(await screen.findByText('Cuenta principal'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Nueva transacción' }));
    await fireEvent.press(await screen.findByRole('radio', { name: 'Débito (retiro)' }));
    await fireEvent.changeText(screen.getByLabelText('Monto (DOP)'), '10');

    await fireEvent.press(screen.getByRole('button', { name: 'Registrar débito' }));

    expect(
      await screen.findByText('Fondos insuficientes: el monto es mayor que el saldo disponible.'),
    ).toBeTruthy();
    expect(screen.getByLabelText('Monto (DOP)')).toBeTruthy(); // still on the form
    expect(server.callsOf('RecordTransaction')).toHaveLength(1);
    expect(server.callsOf('Transactions')).toHaveLength(1); // nothing reloaded: nothing changed
  });

  it('a new account appears in the list as soon as it is created', async () => {
    const server = await openApp();
    await screen.findByText('Cuenta principal');

    await fireEvent.press(screen.getByRole('button', { name: 'Nueva cuenta' }));
    await fireEvent.changeText(await screen.findByLabelText('Nombre de la cuenta'), 'Negocio');
    await fireEvent.press(screen.getByRole('button', { name: 'Crear cuenta' }));

    expect(await screen.findByText('Negocio')).toBeTruthy();
    expect(server.callsOf('CreateAccount')).toHaveLength(1);
    expect(server.callsOf('Accounts').length).toBeGreaterThanOrEqual(2);
  });
});
