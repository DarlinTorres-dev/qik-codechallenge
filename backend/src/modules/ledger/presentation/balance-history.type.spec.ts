import { Money } from '../../../common/money/money';
import { Currency } from '../../accounts/domain/account';
import type { BalanceHistory } from '../domain/balance-history';
import { BalanceHistoryDto } from './balance-history.type';

describe('BalanceHistoryDto.from', () => {
  const history: BalanceHistory = {
    accountId: '3f0d1b2c-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
    currency: Currency.USD,
    timeZone: 'America/Santo_Domingo',
    openingBalance: Money.parse('0.10'),
    points: [
      { date: '2026-12-07', balance: Money.parse('0.30'), entryCount: 2 },
      { date: '2026-12-08', balance: Money.parse('92233720368547758.07'), entryCount: 0 },
    ],
  };

  it('sends every amount as an exact decimal STRING with two decimals, never a number', () => {
    const dto = BalanceHistoryDto.from(history);

    expect(dto.openingBalance).toBe('0.10');
    // 0.1 + 0.2 is 0.30000000000000004 as a float: here it is exactly 0.30.
    expect(dto.points.map((p) => p.balance)).toEqual(['0.30', '92233720368547758.07']);
    for (const value of [dto.openingBalance, ...dto.points.map((p) => p.balance)]) {
      expect(typeof value).toBe('string');
    }
  });

  it('keeps the day, the entry count, the currency and the time zone as they are', () => {
    const dto = BalanceHistoryDto.from(history);

    expect(dto.accountId).toBe(history.accountId);
    expect(dto.currency).toBe(Currency.USD);
    expect(dto.timeZone).toBe('America/Santo_Domingo');
    expect(dto.points.map((p) => [p.date, p.entryCount])).toEqual([
      ['2026-12-07', 2],
      ['2026-12-08', 0],
    ]);
  });
});
