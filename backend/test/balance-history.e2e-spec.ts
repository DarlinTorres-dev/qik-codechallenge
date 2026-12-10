import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { InvalidTimeZoneError } from '../src/modules/ledger/domain/ledger.errors';
import { BalanceHistoryRepository } from '../src/modules/ledger/domain/ports';
import { createApp, flushCache, resetDatabase } from './helpers/create-app';
import { graphql, type GraphqlResponse, type Session, signUp } from './helpers/graphql';
import { entryOf, errorCode, lit, record } from './helpers/ledger';

const MISSING_ID = '99999999-9999-4999-8999-999999999999';
const RD = 'America/Santo_Domingo'; // UTC-4 all year: no daylight saving to muddy the expectations

interface PointView {
  date: string;
  balance: string;
  entryCount: number;
}

interface HistoryView {
  accountId: string;
  currency: string;
  timeZone: string;
  openingBalance: string;
  points: PointView[];
}

interface SeedEntry {
  type: 'CREDIT' | 'DEBIT';
  /** Whole cents, as the database stores them. */
  amount: string;
  /** The account balance right after this entry, in whole cents. */
  after: string;
  /** Days before today IN THE TIME ZONE USED TO SEED (RD), and the local wall-clock time. */
  daysAgo: number;
  at: string;
}

/** The calendar date `daysAgo` days before today in `timeZone`: computed by ICU, not by PostgreSQL. */
function localDate(timeZone: string, daysAgo = 0, instant = new Date()): string {
  const [year, month, day] = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .format(instant)
    .split('-')
    .map(Number);
  return new Date(Date.UTC(year ?? 0, (month ?? 1) - 1, (day ?? 1) - daysAgo))
    .toISOString()
    .slice(0, 10);
}

describe('Balance history (GraphQL, real PostgreSQL)', () => {
  let app: INestApplication;
  let db: DataSource;
  let ana: Session;
  let bruno: Session;

  const openAccount = async (token: string, currency = 'USD'): Promise<string> => {
    const response = await graphql<{ createAccount: { id: string } }>(
      app,
      `mutation { createAccount(input: { name: "History test", type: SAVINGS, currency: ${currency} }) { id } }`,
      token,
    );
    const id = response.data?.createAccount.id;
    if (!id) {
      throw new Error(`createAccount failed: ${JSON.stringify(response.errors)}`);
    }
    return id;
  };

  /**
   * Writes the past directly (the application can only stamp "now"): the account is made to look
   * opened `openedDaysAgo` days ago, entries are appended with chosen timestamps, and the stored
   * balance is set to the last `balance_after`, exactly as the ledger would have left it.
   */
  const seedPast = async (
    accountId: string,
    openedDaysAgo: number,
    entries: SeedEntry[],
  ): Promise<void> => {
    await db.query(
      `UPDATE accounts SET created_at = ((now() AT TIME ZONE $2::text)::date - $3::int + time '12:00') AT TIME ZONE $2::text WHERE id = $1`,
      [accountId, RD, openedDaysAgo],
    );
    for (const entry of entries) {
      await db.query(
        `INSERT INTO transactions (account_id, type, amount, balance_after, created_at)
         VALUES ($1, $2, $3, $4, ((now() AT TIME ZONE $5::text)::date - $6::int + $7::time) AT TIME ZONE $5::text)`,
        [accountId, entry.type, entry.amount, entry.after, RD, entry.daysAgo, entry.at],
      );
    }
    const last = entries.at(-1);
    if (last) {
      await db.query(`UPDATE accounts SET balance = $2 WHERE id = $1`, [accountId, last.after]);
    }
    await flushCache(app); // raw SQL bypasses the application's own cache invalidation
  };

  const historyQuery = (accountId: string, days: number | string, timeZone: string): string =>
    `{ balanceHistory(accountId: ${lit(accountId)}, days: ${days}, timeZone: ${lit(timeZone)}) {
         accountId currency timeZone openingBalance points { date balance entryCount } } }`;

  const history = (
    token: string | undefined,
    accountId: string,
    days: number | string,
    timeZone: string,
  ): Promise<GraphqlResponse<{ balanceHistory: HistoryView }>> =>
    graphql<{ balanceHistory: HistoryView }>(app, historyQuery(accountId, days, timeZone), token);

  const historyOf = async (
    token: string,
    accountId: string,
    days: number,
    timeZone: string,
  ): Promise<HistoryView> => {
    const response = await history(token, accountId, days, timeZone);
    if (!response.data) {
      throw new Error(`balanceHistory failed: ${JSON.stringify(response.errors)}`);
    }
    return response.data.balanceHistory;
  };

  const summaryOf = async (token: string, accountId: string) => {
    const response = await graphql<{
      balanceSummary: { balance: string; transactionCount: number };
    }>(app, `{ balanceSummary(accountId: ${lit(accountId)}) { balance transactionCount } }`, token);
    if (!response.data) {
      throw new Error(`balanceSummary failed: ${JSON.stringify(response.errors)}`);
    }
    return response.data.balanceSummary;
  };

  const shape = (points: PointView[]): [string, string, number][] =>
    points.map((p) => [p.date, p.balance, p.entryCount]);

  beforeAll(async () => {
    app = await createApp();
    db = app.get(DataSource);
    await resetDatabase(app);
    ana = await signUp(app, 'ana@example.com', 'Ana Pérez');
    bruno = await signUp(app, 'bruno@example.com', 'Bruno Díaz');
  });

  afterAll(async () => {
    await app.close();
  });

  describe('the closing balance of each day', () => {
    let account: string;

    beforeAll(async () => {
      account = await openAccount(ana.accessToken);
      // Opened 10 days ago. 100.00 credited and 30.25 debited the same day (5 days ago), 0.05 credited
      // 2 days ago, and 10.00 credited yesterday at 23:59:30 (the very end of the day).
      await seedPast(account, 10, [
        { type: 'CREDIT', amount: '10000', after: '10000', daysAgo: 5, at: '09:00' },
        { type: 'DEBIT', amount: '3025', after: '6975', daysAgo: 5, at: '18:00' },
        { type: 'CREDIT', amount: '5', after: '6980', daysAgo: 2, at: '12:00' },
        { type: 'CREDIT', amount: '1000', after: '7980', daysAgo: 1, at: '23:59:30' },
      ]);
    });

    it('gives one point per day from the day the account was opened to today, with exact balances', async () => {
      const result = await historyOf(ana.accessToken, account, 30, RD);

      expect(result.accountId).toBe(account);
      expect(result.currency).toBe('USD');
      expect(result.timeZone).toBe(RD);
      expect(result.openingBalance).toBe('0.00');
      expect(shape(result.points)).toEqual([
        [localDate(RD, 10), '0.00', 0], // opened (a day without entries keeps the balance: 0)
        [localDate(RD, 9), '0.00', 0],
        [localDate(RD, 8), '0.00', 0],
        [localDate(RD, 7), '0.00', 0],
        [localDate(RD, 6), '0.00', 0],
        [localDate(RD, 5), '69.75', 2], // two entries: the day closes with the LAST one
        [localDate(RD, 4), '69.75', 0],
        [localDate(RD, 3), '69.75', 0],
        [localDate(RD, 2), '69.80', 1],
        [localDate(RD, 1), '79.80', 1], // 23:59:30 still belongs to that day
        [localDate(RD, 0), '79.80', 0],
      ]);
    });

    it('never starts before the account existed, however many days are asked for', async () => {
      const result = await historyOf(ana.accessToken, account, 366, RD);

      expect(result.points).toHaveLength(11);
      expect(result.points[0]?.date).toBe(localDate(RD, 10));
    });

    it('opens the window with the balance the account had when it began', async () => {
      const result = await historyOf(ana.accessToken, account, 3, RD);

      expect(result.openingBalance).toBe('69.75'); // the close of 3 days ago
      expect(shape(result.points)).toEqual([
        [localDate(RD, 2), '69.80', 1],
        [localDate(RD, 1), '79.80', 1],
        [localDate(RD, 0), '79.80', 0],
      ]);
    });

    it("a single day starts from yesterday's close and ends at the current balance", async () => {
      const result = await historyOf(ana.accessToken, account, 1, RD);

      expect(result.openingBalance).toBe('79.80');
      expect(shape(result.points)).toEqual([[localDate(RD, 0), '79.80', 0]]);
    });

    it('ends exactly at the current balance and counts exactly the ledger entries', async () => {
      const result = await historyOf(ana.accessToken, account, 30, RD);
      const summary = await summaryOf(ana.accessToken, account);

      expect(result.points.at(-1)?.balance).toBe(summary.balance);
      expect(result.points.reduce((sum, p) => sum + p.entryCount, 0)).toBe(
        summary.transactionCount,
      );
    });

    it('is oldest first, with consecutive days and no gaps', async () => {
      const { points } = await historyOf(ana.accessToken, account, 30, RD);

      points.forEach((point, index) => {
        expect(point.date).toBe(localDate(RD, points.length - 1 - index));
      });
    });
  });

  describe('time zones', () => {
    let account: string;
    let instant: Date;
    const ZONES = [
      'UTC',
      RD,
      'Pacific/Kiritimati', // UTC+14
      'Etc/GMT+12', // UTC-12
      'Asia/Kolkata', // UTC+5:30
      'America/New_York', // daylight saving
      'Pacific/Auckland', // daylight saving, the other hemisphere
    ];

    beforeAll(async () => {
      account = await openAccount(ana.accessToken);
      await db.query(`UPDATE accounts SET created_at = now() - interval '20 days' WHERE id = $1`, [
        account,
      ]);
      // ONE entry of 5.00 at a precise instant: 03:30 UTC, three days ago.
      await db.query(
        `INSERT INTO transactions (account_id, type, amount, balance_after, created_at)
         VALUES ($1, 'CREDIT', 500, 500,
                 (date_trunc('day', now() AT TIME ZONE 'UTC') - interval '3 days' + interval '3 hours 30 minutes') AT TIME ZONE 'UTC')`,
        [account],
      );
      await db.query(`UPDATE accounts SET balance = 500 WHERE id = $1`, [account]);
      const rows: { created_at: Date }[] = await db.query(
        `SELECT created_at FROM transactions WHERE account_id = $1`,
        [account],
      );
      instant = rows[0]?.created_at ?? new Date(0);
      await flushCache(app);
    });

    it.each(ZONES)(
      'puts the entry on the day it happened in %s, as an independent ICU calculation says',
      async (zone) => {
        const { points } = await historyOf(ana.accessToken, account, 30, zone);
        const withEntry = points.filter((p) => p.entryCount > 0);

        expect(withEntry).toHaveLength(1);
        expect(withEntry[0]?.date).toBe(localDate(zone, 0, instant));
        expect(withEntry[0]?.balance).toBe('5.00');
        // Before that day nothing had been credited; from then on the balance holds.
        for (const point of points) {
          expect(point.balance).toBe(point.date < (withEntry[0]?.date ?? '') ? '0.00' : '5.00');
        }
      },
    );

    it('is the same instant on different days depending on the zone (so the zone really matters)', async () => {
      const utc = await historyOf(ana.accessToken, account, 30, 'UTC');
      const rd = await historyOf(ana.accessToken, account, 30, RD);
      const dayIn = (h: HistoryView) => h.points.find((p) => p.entryCount > 0)?.date;

      // 03:30 UTC is 23:30 of the PREVIOUS day in Santo Domingo.
      expect(dayIn(utc)).not.toBe(dayIn(rd));
    });
  });

  describe('exactness', () => {
    it('keeps every cent of the largest balance PostgreSQL can hold', async () => {
      const account = await openAccount(ana.accessToken);
      await seedPast(account, 3, [
        {
          type: 'CREDIT',
          amount: '9223372036854775807',
          after: '9223372036854775807',
          daysAgo: 1,
          at: '10:00',
        },
      ]);

      const { points } = await historyOf(ana.accessToken, account, 30, RD);

      expect(points.at(-1)?.balance).toBe('92233720368547758.07');
    });

    it('adds up through the application exactly: 0.10 + 0.20 is 0.30, never 0.30000000000000004', async () => {
      const account = await openAccount(ana.accessToken, 'DOP');
      entryOf(
        await record(app, ana.accessToken, { accountId: account, type: 'CREDIT', amount: '0.10' }),
      );
      const second = entryOf(
        await record(app, ana.accessToken, { accountId: account, type: 'CREDIT', amount: '0.20' }),
      );
      const third = entryOf(
        await record(app, ana.accessToken, { accountId: account, type: 'DEBIT', amount: '0.05' }),
      );

      const result = await historyOf(ana.accessToken, account, 7, 'UTC');

      expect(second.balanceAfter).toBe('0.30');
      expect(result.currency).toBe('DOP');
      expect(result.openingBalance).toBe('0.00');
      // The account was opened just now: one day, and that day holds all three entries.
      expect(shape(result.points)).toEqual([[localDate('UTC'), '0.25', 3]]);
      expect(result.points.at(-1)?.balance).toBe(third.balanceAfter);
    });
  });

  describe('an account without entries', () => {
    it('has a single point for today at zero, not an invented past', async () => {
      const account = await openAccount(ana.accessToken);

      const result = await historyOf(ana.accessToken, account, 90, 'UTC');

      expect(result.openingBalance).toBe('0.00');
      expect(shape(result.points)).toEqual([[localDate('UTC'), '0.00', 0]]);
    });
  });

  describe('while the ledger is being written', () => {
    it('every answer is one consistent snapshot, and the final one matches the summary', async () => {
      const account = await openAccount(ana.accessToken);
      const writes = Array.from({ length: 15 }, () =>
        record(app, ana.accessToken, { accountId: account, type: 'CREDIT', amount: '1.00' }),
      );
      const reads = Array.from({ length: 8 }, () => history(ana.accessToken, account, 7, 'UTC'));

      const [responses] = await Promise.all([Promise.all(reads), Promise.all(writes)]);

      // Every credit is exactly 1.00 and the account started empty, so in ANY consistent snapshot
      // the balance of today is entryCount x 1.00. A torn read would break that equation.
      for (const response of responses) {
        const today = response.data?.balanceHistory.points.at(-1);
        expect(today).toBeDefined();
        expect(today?.balance).toBe(`${today?.entryCount}.00`);
      }
      const final = await historyOf(ana.accessToken, account, 7, 'UTC');
      const summary = await summaryOf(ana.accessToken, account);
      expect(final.points.at(-1)).toEqual({
        date: localDate('UTC'),
        balance: '15.00',
        entryCount: 15,
      });
      expect(summary).toEqual({ balance: '15.00', transactionCount: 15 });
    });
  });

  describe('who can ask', () => {
    let anaAccount: string;

    beforeAll(async () => {
      anaAccount = await openAccount(ana.accessToken);
    });

    it("answers NOT_FOUND for somebody else's account, exactly as for one that does not exist", async () => {
      const foreign = await history(bruno.accessToken, anaAccount, 30, 'UTC');
      const missing = await history(bruno.accessToken, MISSING_ID, 30, 'UTC');

      expect(errorCode(foreign)).toBe('NOT_FOUND');
      expect(errorCode(missing)).toBe('NOT_FOUND');
      expect(foreign.data).toBeNull();
      expect(foreign.errors?.[0]?.message).toBe(missing.errors?.[0]?.message);
    });

    it('requires a valid session', async () => {
      const response = await history(undefined, anaAccount, 30, 'UTC');

      expect(errorCode(response)).toBe('UNAUTHENTICATED');
      expect(response.data ?? null).toBeNull();
    });

    it('rejects a malformed account id', async () => {
      const response = await history(ana.accessToken, 'not-a-uuid', 30, 'UTC');

      expect(response.errors).toBeDefined();
      expect(response.data ?? null).toBeNull();
    });
  });

  describe('bad input', () => {
    let account: string;

    beforeAll(async () => {
      account = await openAccount(ana.accessToken);
    });

    it.each([0, -5, 367, 100000])('refuses %i days', async (days) => {
      const response = await history(ana.accessToken, account, days, 'UTC');

      expect(errorCode(response)).toBe('INVALID_HISTORY_RANGE');
    });

    it.each(['EST', 'EST5EDT', '+04:00', 'GMT-4', 'Mars/Olympus', 'america/santo_domingo', ''])(
      'refuses the time zone %p',
      async (zone) => {
        const response = await history(ana.accessToken, account, 30, zone);

        expect(errorCode(response)).toBe('INVALID_TIME_ZONE');
      },
    );

    it('refuses a request without days or time zone at the schema level', async () => {
      const response = await graphql(
        app,
        `{ balanceHistory(accountId: ${lit(account)}) { accountId } }`,
        ana.accessToken,
      );

      expect(response.errors).toBeDefined();
    });

    it('turns a zone that PostgreSQL itself does not know into INVALID_TIME_ZONE (the database is the last line)', async () => {
      // A name that passes the format check but that no tz database has.
      await expect(
        app.get(BalanceHistoryRepository).find(account, { days: 1, timeZone: 'Mars/Olympus' }),
      ).rejects.toBeInstanceOf(InvalidTimeZoneError);
    });
  });
});
