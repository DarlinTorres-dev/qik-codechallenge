import { Currency } from '../../accounts/domain/account';
import { type BalanceHistoryRow, toBalanceHistory } from './typeorm-balance-history.repository';

const ACCOUNT = '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d';
const TZ = 'America/Santo_Domingo';

const row = (overrides: Partial<BalanceHistoryRow> = {}): BalanceHistoryRow => ({
  currency: Currency.DOP,
  opening_balance: '0',
  day: '2026-12-08',
  closing_balance: '0',
  entry_count: '0',
  ...overrides,
});

describe('toBalanceHistory', () => {
  it('has no history when the database returned no rows (the account does not exist)', () => {
    expect(toBalanceHistory(ACCOUNT, TZ, [])).toBeNull();
  });

  it('turns the rows into exact money, one point per day in the order received', () => {
    const history = toBalanceHistory(ACCOUNT, TZ, [
      row({
        currency: Currency.USD,
        opening_balance: '6975',
        day: '2026-12-06',
        closing_balance: '6980',
        entry_count: '1',
      }),
      row({
        currency: Currency.USD,
        opening_balance: '6975',
        day: '2026-12-07',
        closing_balance: '7980',
        entry_count: '2',
      }),
      row({
        currency: Currency.USD,
        opening_balance: '6975',
        day: '2026-12-08',
        closing_balance: '7980',
        entry_count: '0',
      }),
    ]);

    expect(history).not.toBeNull();
    expect(history?.accountId).toBe(ACCOUNT);
    expect(history?.currency).toBe(Currency.USD);
    expect(history?.timeZone).toBe(TZ);
    expect(history?.openingBalance.toString()).toBe('69.75');
    expect(history?.points.map((p) => [p.date, p.balance.toString(), p.entryCount])).toEqual([
      ['2026-12-06', '69.80', 1],
      ['2026-12-07', '79.80', 2],
      ['2026-12-08', '79.80', 0],
    ]);
  });

  it('keeps every cent of a balance no JavaScript number could hold (BIGINT maximum)', () => {
    const history = toBalanceHistory(ACCOUNT, TZ, [
      row({ closing_balance: '9223372036854775807', opening_balance: '9007199254740993' }),
    ]);

    expect(history?.openingBalance.toString()).toBe('90071992547409.93');
    expect(history?.points[0]?.balance.toString()).toBe('92233720368547758.07');
  });

  it('reads the opening balance and the currency from the first row only (they repeat on each row)', () => {
    const history = toBalanceHistory(ACCOUNT, TZ, [
      row({ opening_balance: '100' }),
      row({ opening_balance: '999', day: '2026-12-09' }),
    ]);

    expect(history?.openingBalance.toString()).toBe('1.00');
  });
});
