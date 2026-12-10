import { act, fireEvent, screen, waitFor } from '@testing-library/react-native';
import {
  createFakeServer,
  deferred,
  graphQlFailure,
  type Handler,
  renderWithServer,
} from '../testing/fake-server';
import { BalanceHistoryScreen } from './BalanceHistoryScreen';

const TZ = 'America/Santo_Domingo';

const history = (overrides: Record<string, unknown> = {}) => ({
  __typename: 'BalanceHistory',
  accountId: 'a1',
  currency: 'USD',
  timeZone: TZ,
  openingBalance: '69.75',
  points: [
    { __typename: 'BalancePoint', date: '2026-12-06', balance: '69.80', entryCount: 1 },
    { __typename: 'BalancePoint', date: '2026-12-07', balance: '79.80', entryCount: 1 },
    { __typename: 'BalancePoint', date: '2026-12-08', balance: '79.80', entryCount: 0 },
  ],
  ...overrides,
});

const reply = (data: unknown) => ({ data: { balanceHistory: data } });

function mount(handler: Handler) {
  const server = createFakeServer({ BalanceHistory: handler });
  return renderWithServer(
    <BalanceHistoryScreen
      navigation={{} as never}
      route={{
        key: 'h',
        name: 'BalanceHistory',
        params: { accountId: 'a1', accountName: 'Viajes' },
      }}
    />,
    server,
  ).then(() => server);
}

beforeEach(() => {
  jest
    .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
    .mockReturnValue({ timeZone: TZ } as Intl.ResolvedDateTimeFormatOptions);
});

afterEach(() => {
  jest.restoreAllMocks();
});

describe('BalanceHistoryScreen', () => {
  it('asks for 30 days in the time zone of the device, and shows the headline figures exactly', async () => {
    const server = await mount(() => reply(history()));

    expect(await screen.findByText('Saldo actual')).toBeTruthy();
    expect(server.callsOf('BalanceHistory')[0]).toEqual({
      accountId: 'a1',
      days: 30,
      timeZone: TZ,
    });
    expect(screen.getByText('Viajes')).toBeTruthy();
    expect(screen.getByText('Evolución del saldo')).toBeTruthy();
    expect(screen.getAllByText('US$ 79.80').length).toBeGreaterThan(0); // today's close
    expect(screen.getByText('Saldo inicial')).toBeTruthy();
    expect(screen.getByText('US$ 69.75')).toBeTruthy();
    expect(screen.getByText('+ US$ 10.05')).toBeTruthy(); // 69.75 -> 79.80
  });

  it('shows no amount at all while the figures load (the currency is not known yet)', async () => {
    const gate = deferred<ReturnType<typeof reply>>();
    await mount(() => gate.promise);

    expect(screen.getByLabelText('Cargando saldos')).toBeTruthy();
    expect(screen.getByLabelText('Cargando evolución del saldo')).toBeTruthy();
    expect(screen.queryByText(/US\$|RD\$/)).toBeNull();

    await act(async () => {
      gate.resolve(reply(history()));
    });
    expect(await screen.findByText('Saldo actual')).toBeTruthy();
    expect(screen.queryByLabelText('Cargando saldos')).toBeNull();
  });

  it('lists the days newest first, each with its entries, closing balance and change', async () => {
    await mount(() => reply(history()));

    const rows = await screen.findAllByTestId('daily-balance-row');
    expect(rows).toHaveLength(3);
    const days = ['08/12/2026', '07/12/2026', '06/12/2026'];
    days.forEach((day, index) => {
      expect(screen.getAllByText(day).length).toBeGreaterThan(0);
      expect(rows[index]).toHaveTextContent(day, { exact: false });
    });
    expect(rows[0]).toHaveTextContent('Sin movimientos', { exact: false });
    expect(rows[1]).toHaveTextContent('+ US$ 10.00', { exact: false });
    expect(rows[2]).toHaveTextContent('+ US$ 0.05', { exact: false });
  });

  it('describes the chart for screen readers with exact start and end balances', async () => {
    await mount(() => reply(history()));

    expect(
      await screen.findByRole('image', {
        name: 'Evolución del saldo en 3 días: de US$ 69.75 a US$ 79.80',
      }),
    ).toBeTruthy();
    expect(screen.getAllByTestId('balance-bar')).toHaveLength(3);
  });

  it('offers 7, 30 and 90 days, starts on 30 and asks again for the one chosen, same time zone', async () => {
    const server = await mount(() => reply(history()));
    await screen.findByText('Saldo actual');
    expect(screen.getByRole('radio', { name: '30 días' }).props.accessibilityState).toEqual({
      selected: true,
    });

    await fireEvent.press(screen.getByRole('radio', { name: '7 días' }));
    await waitFor(() => expect(server.callsOf('BalanceHistory')).toHaveLength(2));
    expect(server.callsOf('BalanceHistory')[1]).toEqual({ accountId: 'a1', days: 7, timeZone: TZ });

    await fireEvent.press(screen.getByRole('radio', { name: '90 días' }));
    await waitFor(() => expect(server.callsOf('BalanceHistory')).toHaveLength(3));
    expect(server.callsOf('BalanceHistory')[2]).toEqual({
      accountId: 'a1',
      days: 90,
      timeZone: TZ,
    });
  });

  it('keeps the period control on screen while another period loads, and never shows stale figures', async () => {
    const gate = deferred<ReturnType<typeof reply>>();
    let calls = 0;
    await mount(() => (++calls === 1 ? reply(history()) : gate.promise));
    await screen.findByText('Saldo actual');

    await fireEvent.press(screen.getByRole('radio', { name: '90 días' }));

    expect(screen.getByRole('radio', { name: '90 días' })).toBeTruthy();
    expect(await screen.findByLabelText('Cargando evolución del saldo')).toBeTruthy();
    expect(screen.queryByText('Saldo inicial')).toBeNull();

    await act(async () => {
      gate.resolve(reply(history({ openingBalance: '0.00' })));
    });
    expect(await screen.findByText('Saldo inicial')).toBeTruthy();
  });

  it('shows an exact balance no float could hold', async () => {
    await mount(() =>
      reply(
        history({
          openingBalance: '0.00',
          points: [
            {
              __typename: 'BalancePoint',
              date: '2026-12-08',
              balance: '92233720368547758.07',
              entryCount: 1,
            },
          ],
        }),
      ),
    );

    expect((await screen.findAllByText('US$ 92,233,720,368,547,758.07')).length).toBeGreaterThan(0);
  });

  it('formats a peso account in pesos', async () => {
    await mount(() => reply(history({ currency: 'DOP' })));

    await screen.findByText('Saldo actual');
    expect(screen.getAllByText('RD$ 79.80').length).toBeGreaterThan(0);
    expect(screen.queryByText(/US\$/)).toBeNull();
  });

  it('says so, without a chart, when the account has had no movements', async () => {
    await mount(() =>
      reply(
        history({
          openingBalance: '0.00',
          points: [
            { __typename: 'BalancePoint', date: '2026-12-08', balance: '0.00', entryCount: 0 },
          ],
        }),
      ),
    );

    expect(await screen.findByText('Esta cuenta aún no tiene movimientos.')).toBeTruthy();
    expect(screen.queryByTestId('balance-bar')).toBeNull();
    expect(screen.getByRole('radio', { name: '7 días' })).toBeTruthy(); // the control stays
  });

  it('still draws a flat history for an account with money but no movements in the period', async () => {
    await mount(() =>
      reply(
        history({
          openingBalance: '10.00',
          points: [
            { __typename: 'BalancePoint', date: '2026-12-08', balance: '10.00', entryCount: 0 },
          ],
        }),
      ),
    );

    expect((await screen.findAllByText('US$ 10.00')).length).toBeGreaterThan(0);
    expect(screen.getAllByTestId('balance-bar')).toHaveLength(1);
    expect(screen.queryByText('Esta cuenta aún no tiene movimientos.')).toBeNull();
  });

  describe('when something goes wrong', () => {
    it('says it could not connect (not a spinner forever) and offers to retry', async () => {
      let attempts = 0;
      const server = await mount(() => {
        if (++attempts === 1) {
          throw new Error('ECONNREFUSED 10.0.0.9:3000');
        }
        return reply(history());
      });

      expect(await screen.findByText(/No se pudo conectar/)).toBeTruthy();
      expect(screen.queryByText(/ECONNREFUSED/)).toBeNull();
      expect(screen.queryByLabelText('Cargando evolución del saldo')).toBeNull();

      await fireEvent.press(screen.getByRole('button', { name: 'Reintentar' }));

      expect(await screen.findByText('Saldo actual')).toBeTruthy();
      expect(server.callsOf('BalanceHistory')).toHaveLength(2);
    });

    it("says the account was not found for one that is not the user's, without server details", async () => {
      await mount(() => graphQlFailure('NOT_FOUND', 'Account 9 does not exist in table accounts'));

      expect(await screen.findByText('No se encontró la cuenta.')).toBeTruthy();
      expect(screen.queryByText(/table accounts/)).toBeNull();
    });

    it('shows a generic message for an error it does not know, never the server text', async () => {
      await mount(() => graphQlFailure('INVALID_TIME_ZONE', 'timeZone must be an IANA name'));

      expect(
        await screen.findByText('Ocurrió un error inesperado. Inténtalo de nuevo.'),
      ).toBeTruthy();
      expect(screen.queryByText(/IANA/)).toBeNull();
    });
  });

  it('falls back to UTC, instead of failing, when the device cannot say its time zone', async () => {
    jest.restoreAllMocks();
    jest
      .spyOn(Intl.DateTimeFormat.prototype, 'resolvedOptions')
      .mockReturnValue({ timeZone: 'EST' } as Intl.ResolvedDateTimeFormatOptions);

    const server = await mount(() => reply(history({ timeZone: 'UTC' })));

    await screen.findByText('Saldo actual');
    expect(server.callsOf('BalanceHistory')[0]).toEqual({
      accountId: 'a1',
      days: 30,
      timeZone: 'UTC',
    });
  });
});
