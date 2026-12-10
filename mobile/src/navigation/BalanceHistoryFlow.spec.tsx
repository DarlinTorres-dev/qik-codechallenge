import { ApolloProvider } from '@apollo/client/react';
import { createNavigationContainerRef, NavigationContainer } from '@react-navigation/native';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import * as AuthContext from '../auth/AuthContext';
import { createFakeServer, graphQlFailure } from '../testing/fake-server';
import { SignedInNavigator } from './RootNavigator';

let mockUuid = 0;
jest.mock('expo-crypto', () => ({
  randomUUID: jest.fn(() => `00000000-0000-4000-8000-${String(++mockUuid).padStart(12, '0')}`),
}));

const TZ = 'America/Santo_Domingo';

/**
 * Through the REAL navigator, screens and Apollo client: from an account, open its balance
 * history, and see it follow the ledger after a new movement. The balance is kept in cents (an
 * integer) by this fake only to keep it simple: the app itself never converts an amount to a number.
 */
function createLedger() {
  let cents = 0;
  let entryCount = 0;
  const today = '2026-12-08';

  const account = () => ({
    __typename: 'AccountDto',
    id: 'a1',
    accountNumber: '123456789012',
    name: 'Cuenta principal',
    type: 'SAVINGS',
    currency: 'USD',
    balance: `${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`,
    status: 'ACTIVE',
  });
  const summary = () => ({
    __typename: 'BalanceSummaryDto',
    accountId: 'a1',
    currency: 'USD',
    balance: account().balance,
    totalCredits: account().balance,
    totalDebits: '0.00',
    transactionCount: entryCount,
  });

  return createFakeServer({
    Accounts: () => ({ data: { accounts: [account()] } }),
    AccountDetail: () => ({ data: { account: account(), balanceSummary: summary() } }),
    Transactions: () => ({
      data: {
        transactions: {
          __typename: 'TransactionPageDto',
          items: [],
          totalCount: entryCount,
          page: 1,
          pageSize: 20,
          hasNextPage: false,
        },
      },
    }),
    BalanceHistory: (variables) => {
      const { accountId, days } = variables as { accountId: string; days: number };
      if (accountId !== 'a1') {
        return graphQlFailure('NOT_FOUND');
      }
      return {
        data: {
          balanceHistory: {
            __typename: 'BalanceHistory',
            accountId: 'a1',
            currency: 'USD',
            timeZone: TZ,
            openingBalance: '0.00',
            // The fake does not model the past: it only needs to answer for the days asked.
            points: [
              {
                __typename: 'BalancePoint',
                date: today,
                balance: account().balance,
                entryCount,
              },
            ].slice(-days),
          },
        },
      };
    },
    RecordTransaction: (variables) => {
      const input = (variables as { input: { amount: string } }).input;
      cents += Math.round(Number(input.amount) * 100);
      entryCount += 1;
      return {
        data: {
          recordTransaction: {
            __typename: 'TransactionDto',
            id: `t${entryCount}`,
            accountId: 'a1',
            type: 'CREDIT',
            amount: input.amount,
            balanceAfter: account().balance,
            description: null,
            createdAt: new Date(2026, 11, 8, 10, 0).toISOString(),
          },
        },
      };
    },
  });
}

const signOut = jest.fn().mockResolvedValue(undefined);
const navigationRef = createNavigationContainerRef();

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
  jest
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockReturnValue({ timeZone: TZ } as Intl.ResolvedDateTimeFormatOptions);
  await render(
    <ApolloProvider client={server.client}>
      <NavigationContainer ref={navigationRef}>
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

describe('balance history flow (real navigator, in-memory ledger)', () => {
  it('opens from the account detail with the right account, and goes back to it', async () => {
    const server = await openApp();
    await fireEvent.press(await screen.findByText('Cuenta principal'));

    await fireEvent.press(await screen.findByRole('button', { name: 'Ver evolución del saldo' }));

    expect(await screen.findByText('Saldo inicial')).toBeTruthy();
    expect(server.callsOf('BalanceHistory')[0]).toEqual({
      accountId: 'a1',
      days: 30,
      timeZone: TZ,
    });
    expect(screen.getByText('Cuenta principal')).toBeTruthy(); // the account name travels with it
    expect(screen.getByText('Esta cuenta aún no tiene movimientos.')).toBeTruthy();
  });

  it('after a new credit, coming back to the history shows the new balance, not the cached one', async () => {
    const server = await openApp();
    await fireEvent.press(await screen.findByText('Cuenta principal'));
    await fireEvent.press(await screen.findByRole('button', { name: 'Ver evolución del saldo' }));
    expect(await screen.findByText('Esta cuenta aún no tiene movimientos.')).toBeTruthy();
    const before = server.callsOf('BalanceHistory').length;

    // History -> back to the detail -> new credit of 100.50 -> back to the detail -> history again.
    await act(async () => {
      navigationRef.goBack(); // what the header's back button does
    });
    await fireEvent.press(await screen.findByRole('button', { name: 'Nueva transacción' }));
    await fireEvent.changeText(await screen.findByLabelText('Monto (USD)'), '100.50');
    await fireEvent.press(screen.getByRole('button', { name: 'Registrar crédito' }));
    await fireEvent.press(await screen.findByRole('button', { name: 'Ver evolución del saldo' }));

    await waitFor(() => expect(server.callsOf('BalanceHistory').length).toBeGreaterThan(before));
    expect((await screen.findAllByText('US$ 100.50')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Esta cuenta aún no tiene movimientos.')).toBeNull();
    expect(screen.getByText('1 movimiento')).toBeTruthy();
  });
});
