import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import type { Transaction } from '../domain/types';
import {
  createFakeServer,
  deferred,
  graphQlFailure,
  type Handler,
  renderWithServer,
} from '../testing/fake-server';
import { AccountDetailScreen } from './AccountDetailScreen';

// Navigation context is not available in a unit test: run the focus callback like an effect, and
// keep it so a test can simulate "coming back to this screen".
const mockFocusCallbacks: (() => void)[] = [];
jest.mock('@react-navigation/native', () => {
  const React = jest.requireActual<typeof import('react')>('react');
  return {
    useFocusEffect: (callback: () => void) => {
      mockFocusCallbacks.push(callback);
      React.useEffect(() => {
        callback();
      }, [callback]);
    },
  };
});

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
const summary = {
  __typename: 'BalanceSummaryDto',
  accountId: 'a1',
  currency: 'DOP',
  balance: '1500.5',
  totalCredits: '2000',
  totalDebits: '499.5',
  transactionCount: 3,
};

const entry = (
  id: string,
  type: 'CREDIT' | 'DEBIT',
  amount: string,
  extra: Partial<Transaction> = {},
) => ({
  __typename: 'TransactionDto',
  id,
  type,
  amount,
  balanceAfter: '100',
  description: null,
  createdAt: new Date(2026, 11, 7, 10, 30).toISOString(),
  ...extra,
});

const page = (
  items: unknown[],
  opts: { totalCount?: number; page?: number; hasNextPage?: boolean } = {},
) => ({
  data: {
    transactions: {
      __typename: 'TransactionPageDto',
      items,
      totalCount: opts.totalCount ?? items.length,
      page: opts.page ?? 1,
      pageSize: 20,
      hasNextPage: opts.hasNextPage ?? false,
    },
  },
});

const baseHandlers = (transactions: Handler): Record<string, Handler> => ({
  AccountDetail: () => ({ data: { account, balanceSummary: summary } }),
  Transactions: transactions,
});

const navigation = { navigate: jest.fn() };

async function mount(transactions: Handler, detail?: Handler) {
  const handlers = baseHandlers(transactions);
  if (detail) {
    handlers.AccountDetail = detail;
  }
  const server = createFakeServer(handlers);
  await renderWithServer(
    <AccountDetailScreen
      navigation={navigation as never}
      route={{ key: 'd', name: 'AccountDetail', params: { accountId: 'a1' } }}
    />,
    server,
  );
  return server;
}

/** The filter form is collapsed until the user asks for it. */
async function openFilters() {
  await fireEvent.press(screen.getByRole('button', { name: 'Filtros' }));
}

beforeEach(() => {
  mockFocusCallbacks.length = 0;
  navigation.navigate.mockClear();
});

describe('AccountDetailScreen: summary', () => {
  it('shows the account, the exact balance and the totals', async () => {
    await mount(() => page([]));

    expect(await screen.findByText('Cuenta principal')).toBeTruthy();
    expect(screen.getByText('Ahorros · 123456789012')).toBeTruthy();
    expect(screen.getByText('RD$ 1,500.50')).toBeTruthy();
    expect(screen.getByText('RD$ 2,000.00')).toBeTruthy();
    expect(screen.getByText('RD$ 499.50')).toBeTruthy();
    expect(screen.getByText('3')).toBeTruthy();
  });

  it('shows a clear error, without server details, and can retry', async () => {
    let attempts = 0;
    await mount(
      () => page([]),
      () => {
        attempts++;
        return attempts === 1
          ? graphQlFailure('NOT_FOUND', 'Account a1 does not exist in table accounts')
          : { data: { account, balanceSummary: summary } };
      },
    );

    expect(await screen.findByText('No se encontró la cuenta.')).toBeTruthy();
    expect(screen.queryByText(/table accounts/)).toBeNull();

    await fireEvent.press(screen.getAllByRole('button', { name: 'Reintentar' })[0] as never);

    expect(await screen.findByText('Cuenta principal')).toBeTruthy();
  });

  it('opens the new transaction form with the account and its currency', async () => {
    await mount(() => page([]));

    await fireEvent.press(await screen.findByRole('button', { name: 'Nueva transacción' }));

    expect(navigation.navigate).toHaveBeenCalledWith('NewTransaction', {
      accountId: 'a1',
      accountName: 'Cuenta principal',
      currency: 'DOP',
    });
  });
});

describe('AccountDetailScreen: transactions', () => {
  it('lists entries with direction, sign, exact amount, note and date', async () => {
    await mount(() =>
      page([
        entry('t1', 'CREDIT', '2000', { description: 'Depósito inicial' }),
        entry('t2', 'DEBIT', '499.5', { balanceAfter: '1500.5' }),
      ]),
    );

    expect(await screen.findByText('Depósito inicial')).toBeTruthy();
    expect(screen.getByText('+ RD$ 2,000.00')).toBeTruthy();
    expect(screen.getByText('− RD$ 499.50')).toBeTruthy();
    expect(screen.getByText('Saldo RD$ 1,500.50')).toBeTruthy();
    expect(screen.getAllByText('07/12/2026 10:30')).toHaveLength(2);
    expect(screen.getByText('2 movimientos')).toBeTruthy();
  });

  it('asks for the first page, 20 at a time, with no filter', async () => {
    const server = await mount(() => page([]));
    await screen.findByText('Cuenta principal');

    expect(server.callsOf('Transactions')).toEqual([
      { accountId: 'a1', filter: {}, page: 1, pageSize: 20 },
    ]);
  });

  it('shows an empty state for an account without entries', async () => {
    await mount(() => page([]));

    expect(await screen.findByText('Esta cuenta aún no tiene movimientos.')).toBeTruthy();
  });

  it('loads the next page on demand and appends it, until there are no more', async () => {
    const server = await mount((variables) =>
      variables.page === 1
        ? page([entry('t1', 'CREDIT', '10')], { totalCount: 2, hasNextPage: true })
        : page([entry('t2', 'DEBIT', '5')], { totalCount: 2, page: 2 }),
    );
    await screen.findByText('+ RD$ 10.00');

    await fireEvent.press(screen.getByRole('button', { name: 'Cargar más' }));

    expect(await screen.findByText('− RD$ 5.00')).toBeTruthy();
    expect(screen.getByText('+ RD$ 10.00')).toBeTruthy(); // the first page is still there
    expect(screen.queryByRole('button', { name: 'Cargar más' })).toBeNull();
    expect(server.callsOf('Transactions').map((call) => call.page)).toEqual([1, 2]);
  });

  it('keeps the rows already shown when loading more fails, and retries that same page', async () => {
    let secondPageAttempts = 0;
    const server = await mount((variables) => {
      if (variables.page === 1) {
        return page([entry('t1', 'CREDIT', '10')], { totalCount: 2, hasNextPage: true });
      }
      secondPageAttempts++;
      if (secondPageAttempts === 1) {
        throw new Error('network down');
      }
      return page([entry('t2', 'DEBIT', '5')], { totalCount: 2, page: 2 });
    });
    await screen.findByText('+ RD$ 10.00');

    await fireEvent.press(screen.getByRole('button', { name: 'Cargar más' }));
    expect(await screen.findByText('No se pudieron cargar los movimientos.')).toBeTruthy();
    expect(screen.getByText('+ RD$ 10.00')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('− RD$ 5.00')).toBeTruthy();
    expect(server.callsOf('Transactions').map((call) => call.page)).toEqual([1, 2, 2]);
  });

  it('shows an error with retry when the first page fails', async () => {
    let attempts = 0;
    await mount(() => {
      attempts++;
      if (attempts === 1) {
        throw new Error('network down');
      }
      return page([entry('t1', 'CREDIT', '10')]);
    });

    expect(await screen.findByText('No se pudieron cargar los movimientos.')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

    expect(await screen.findByText('+ RD$ 10.00')).toBeTruthy();
  });

  it('reloads from the first page when the user comes back to the screen (a new entry shows up)', async () => {
    let calls = 0;
    const server = await mount(() => {
      calls++;
      return calls === 1
        ? page([entry('t1', 'CREDIT', '10')])
        : page([entry('t2', 'DEBIT', '3'), entry('t1', 'CREDIT', '10')]);
    });
    await screen.findByText('+ RD$ 10.00');
    expect(screen.queryByText('− RD$ 3.00')).toBeNull();

    await act(async () => {
      mockFocusCallbacks.at(-1)?.(); // the screen regains focus
    });

    expect(await screen.findByText('− RD$ 3.00')).toBeTruthy();
    expect(server.callsOf('Transactions')).toHaveLength(2);
  });

  it('does not reload twice on the first focus', async () => {
    const server = await mount(() => page([]));
    await screen.findByText('Esta cuenta aún no tiene movimientos.');

    expect(server.callsOf('Transactions')).toHaveLength(1);
  });
});

describe('AccountDetailScreen: USD accounts', () => {
  const usdAccount = { ...account, currency: 'USD' };
  const usdSummary = { ...summary, currency: 'USD' };

  it('shows every amount in US$, never in RD$, even when the movements arrive before the account', async () => {
    const accountReply = deferred<{ data: unknown }>();
    const server = await mount(
      () => page([entry('t1', 'CREDIT', '10'), entry('t2', 'DEBIT', '5', { balanceAfter: '5' })]),
      () => accountReply.promise,
    );

    // The movements are already here; the account (which knows the currency) is not.
    await screen.findByLabelText('Cargando cuenta');
    await waitFor(() => expect(server.callsOf('Transactions')).toHaveLength(1));
    await act(async () => {
      await new Promise((done) => setTimeout(done, 0)); // let the movements land
    });
    expect(screen.queryByText(/RD\$/)).toBeNull();

    await act(async () => {
      accountReply.resolve({ data: { account: usdAccount, balanceSummary: usdSummary } });
    });

    expect(await screen.findByText('US$ 1,500.50')).toBeTruthy();
    expect(screen.getByText('+ US$ 10.00')).toBeTruthy();
    expect(screen.getByText('− US$ 5.00')).toBeTruthy();
    expect(screen.getByText('Saldo US$ 5.00')).toBeTruthy();
    expect(screen.queryByText(/RD\$/)).toBeNull();
  });

  it('never labels the movements of a USD account as RD$ when the account fails to load', async () => {
    await mount(
      () => page([entry('t1', 'CREDIT', '10')]),
      () => graphQlFailure('NOT_FOUND'),
    );

    expect(await screen.findByText('No se encontró la cuenta.')).toBeTruthy();
    expect(screen.queryByText(/RD\$/)).toBeNull();
    expect(screen.queryByText('+ RD$ 10.00')).toBeNull();
  });

  it('opens the new transaction form with USD', async () => {
    await mount(
      () => page([]),
      () => ({ data: { account: usdAccount, balanceSummary: usdSummary } }),
    );

    await fireEvent.press(await screen.findByRole('button', { name: 'Nueva transacción' }));

    expect(navigation.navigate).toHaveBeenCalledWith('NewTransaction', {
      accountId: 'a1',
      accountName: 'Cuenta principal',
      currency: 'USD',
    });
  });
});

describe('AccountDetailScreen: filters', () => {
  it('keeps the filter form collapsed until asked, and keeps what was typed when it is collapsed again', async () => {
    await mount(() => page([]));
    await screen.findByText('Esta cuenta aún no tiene movimientos.');
    expect(screen.queryByLabelText('Desde')).toBeNull();
    expect(screen.getByRole('button', { name: 'Filtros' })).toHaveProp('accessibilityState', {
      expanded: false,
    });

    await openFilters();
    await fireEvent.changeText(screen.getByLabelText('Desde'), '2026-01-01');
    expect(screen.getByRole('button', { name: 'Filtros' })).toHaveProp('accessibilityState', {
      expanded: true,
    });

    await openFilters(); // collapse
    expect(screen.queryByLabelText('Desde')).toBeNull();
    await openFilters(); // expand again
    expect(screen.getByLabelText('Desde').props.value).toBe('2026-01-01');
  });

  it('tells assistive technology when filters are active', async () => {
    await mount(() => page([]));
    await screen.findByText('Esta cuenta aún no tiene movimientos.');
    expect(
      screen.getByRole('button', { name: 'Filtros' }).props.accessibilityValue?.text,
    ).toBeUndefined();

    await openFilters();
    await fireEvent.press(screen.getByRole('radio', { name: 'Débitos' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar filtros' }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Filtros' }).props.accessibilityValue).toEqual({
        text: 'activos',
      }),
    );
  });

  it('filters by type and says the list is filtered', async () => {
    const server = await mount((variables) => {
      const filter = variables.filter as { type?: string };
      return filter.type === 'CREDIT'
        ? page([entry('t1', 'CREDIT', '10')])
        : page([entry('t1', 'CREDIT', '10'), entry('t2', 'DEBIT', '5')]);
    });
    await screen.findByText('− RD$ 5.00');

    await openFilters();
    await fireEvent.press(screen.getByRole('radio', { name: 'Créditos' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar filtros' }));

    await waitFor(() => expect(screen.queryByText('− RD$ 5.00')).toBeNull());
    expect(screen.getByText('1 movimiento con estos filtros')).toBeTruthy();
    expect(server.callsOf('Transactions').at(-1)).toMatchObject({
      filter: { type: 'CREDIT' },
      page: 1,
    });
  });

  it('does not query until "Aplicar filtros" is pressed', async () => {
    const server = await mount(() => page([]));
    await screen.findByText('Esta cuenta aún no tiene movimientos.');

    await openFilters();
    await fireEvent.press(screen.getByRole('radio', { name: 'Débitos' }));
    await fireEvent.changeText(screen.getByLabelText('Desde'), '2026-01-01');

    expect(server.callsOf('Transactions')).toHaveLength(1);
  });

  it('sends the dates as the start and end of the typed days, inclusive', async () => {
    const server = await mount(() => page([]));
    await screen.findByText('Esta cuenta aún no tiene movimientos.');

    await openFilters();
    await fireEvent.changeText(screen.getByLabelText('Desde'), '2026-03-01');
    await fireEvent.changeText(screen.getByLabelText('Hasta'), '2026-03-31');
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar filtros' }));

    await waitFor(() => expect(server.callsOf('Transactions')).toHaveLength(2));
    const filter = server.callsOf('Transactions')[1]?.filter as { from: string; to: string };
    expect(new Date(filter.from).getTime()).toBe(new Date(2026, 2, 1, 0, 0, 0, 0).getTime());
    expect(new Date(filter.to).getTime()).toBe(new Date(2026, 2, 31, 23, 59, 59, 999).getTime());
  });

  it('rejects a bad date locally, shows why and does not call the server', async () => {
    const server = await mount(() => page([]));
    await screen.findByText('Esta cuenta aún no tiene movimientos.');

    await openFilters();
    await fireEvent.changeText(screen.getByLabelText('Desde'), '2026-02-31');
    await fireEvent.changeText(screen.getByLabelText('Hasta'), 'mañana');
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar filtros' }));

    expect(screen.getByText('Esa fecha no existe.')).toBeTruthy();
    expect(screen.getByText('Usa el formato AAAA-MM-DD.')).toBeTruthy();
    expect(server.callsOf('Transactions')).toHaveLength(1);
  });

  it('rejects a start date after the end date', async () => {
    const server = await mount(() => page([]));
    await screen.findByText('Esta cuenta aún no tiene movimientos.');

    await openFilters();
    await fireEvent.changeText(screen.getByLabelText('Desde'), '2026-05-10');
    await fireEvent.changeText(screen.getByLabelText('Hasta'), '2026-05-01');
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar filtros' }));

    expect(screen.getByText('La fecha inicial no puede ser posterior a la final.')).toBeTruthy();
    expect(server.callsOf('Transactions')).toHaveLength(1);
  });

  it('has its own empty message when nothing matches, and "Limpiar" brings everything back', async () => {
    const server = await mount((variables) => {
      const filter = variables.filter as { type?: string };
      return filter.type === 'DEBIT' ? page([]) : page([entry('t1', 'CREDIT', '10')]);
    });
    await screen.findByText('+ RD$ 10.00');

    await openFilters();
    await fireEvent.press(screen.getByRole('radio', { name: 'Débitos' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar filtros' }));
    expect(await screen.findByText('No hay movimientos con estos filtros.')).toBeTruthy();

    await fireEvent.press(screen.getByRole('button', { name: 'Limpiar' }));

    expect(await screen.findByText('+ RD$ 10.00')).toBeTruthy();
    expect(server.callsOf('Transactions').at(-1)).toMatchObject({ filter: {}, page: 1 });
  });

  it('starts over from page 1 when the filter changes, never mixing pages of different filters', async () => {
    const server = await mount((variables) => {
      const filter = variables.filter as { type?: string };
      if (filter.type === 'DEBIT') {
        return page([entry('d1', 'DEBIT', '7')], { totalCount: 1 });
      }
      return variables.page === 1
        ? page([entry('c1', 'CREDIT', '10')], { totalCount: 2, hasNextPage: true })
        : page([entry('c2', 'CREDIT', '20')], { totalCount: 2, page: 2 });
    });
    await screen.findByText('+ RD$ 10.00');
    await fireEvent.press(screen.getByRole('button', { name: 'Cargar más' }));
    await screen.findByText('+ RD$ 20.00');

    await openFilters();
    await fireEvent.press(screen.getByRole('radio', { name: 'Débitos' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar filtros' }));

    expect(await screen.findByText('− RD$ 7.00')).toBeTruthy();
    expect(screen.queryByText('+ RD$ 10.00')).toBeNull();
    expect(screen.queryByText('+ RD$ 20.00')).toBeNull();
    expect(server.callsOf('Transactions').at(-1)).toMatchObject({ page: 1 });
  });

  it('ignores a slow answer for an old filter: it can never overwrite the current rows', async () => {
    const slow = deferred<ReturnType<typeof page>>();
    let calls = 0;
    await mount((variables) => {
      calls++;
      const filter = variables.filter as { type?: string };
      if (calls === 1) {
        return slow.promise; // the unfiltered request is slow
      }
      return filter.type === 'DEBIT' ? page([entry('d1', 'DEBIT', '7')]) : page([]);
    });
    await screen.findByText('Cuenta principal');

    await openFilters();
    await fireEvent.press(screen.getByRole('radio', { name: 'Débitos' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Aplicar filtros' }));
    expect(await screen.findByText('− RD$ 7.00')).toBeTruthy();

    await act(async () => {
      slow.resolve(page([entry('old', 'CREDIT', '999')]));
    });

    expect(screen.queryByText('+ RD$ 999.00')).toBeNull();
    expect(screen.getByText('− RD$ 7.00')).toBeTruthy();
  });
});
