import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { Money } from '../../../common/money/money';
import type { Currency } from '../../accounts/domain/account';
import type { BalanceHistory, BalanceHistoryRequest } from '../domain/balance-history';
import { InvalidTimeZoneError } from '../domain/ledger.errors';
import { BalanceHistoryRepository } from '../domain/ports';
import { TransactionEntity } from './transaction.entity';

const PG_INVALID_PARAMETER_VALUE = '22023'; // raised for a time zone PostgreSQL does not know

/** One row per day. The opening balance and the currency repeat on every row. */
export interface BalanceHistoryRow {
  currency: Currency;
  opening_balance: string;
  day: string;
  closing_balance: string;
  entry_count: string;
}

/**
 * Everything in ONE statement, so every number comes from the same snapshot even while a
 * credit or debit commits. All the arithmetic stays in PostgreSQL's exact types and travels as
 * text: no JavaScript number ever touches an amount.
 *
 *  - `bounds`: the days to show, in the CALLER's time zone: from the later of (today - days + 1)
 *    and the day the account was opened (nothing is invented before the account existed) up to
 *    today. LEAST guards the impossible case of an account "opened in the future" (clock skew).
 *  - closing balance of a day: `balance_after` of the last entry created before the NEXT local
 *    midnight. Ledger entries are appended while the account row is locked and stamped with
 *    clock_timestamp(), so creation order IS balance order. A day without entries keeps the
 *    balance of the day before, which is the true balance: nothing moved.
 *  - opening balance: the same lookup at the start of the first day, or 0 when there was none.
 *  - Both lookups use the index (account_id, created_at DESC, id DESC) without sorting.
 */
const HISTORY_SQL = `
WITH acct AS (
  SELECT a.currency, (a.created_at AT TIME ZONE $2::text)::date AS opened_on
    FROM accounts a
   WHERE a.id = $1
), bounds AS (
  SELECT currency,
         LEAST(
           GREATEST((now() AT TIME ZONE $2::text)::date - ($3::int - 1), opened_on),
           (now() AT TIME ZONE $2::text)::date
         ) AS first_day,
         (now() AT TIME ZONE $2::text)::date AS last_day
    FROM acct
), opening AS (
  SELECT COALESCE(
           (SELECT t.balance_after
              FROM transactions t
             WHERE t.account_id = $1
               AND t.created_at < (b.first_day::timestamp AT TIME ZONE $2::text)
             ORDER BY t.created_at DESC, t.id DESC
             LIMIT 1),
           0) AS balance
    FROM bounds b
), days AS (
  SELECT b.currency, g::date AS day
    FROM bounds b,
         generate_series(b.first_day::timestamp, b.last_day::timestamp, interval '1 day') AS g
)
SELECT d.currency AS currency,
       o.balance::text AS opening_balance,
       to_char(d.day, 'YYYY-MM-DD') AS day,
       COALESCE(
         (SELECT t.balance_after
            FROM transactions t
           WHERE t.account_id = $1
             AND t.created_at < ((d.day + 1)::timestamp AT TIME ZONE $2::text)
           ORDER BY t.created_at DESC, t.id DESC
           LIMIT 1),
         0)::text AS closing_balance,
       (SELECT count(*)
          FROM transactions t
         WHERE t.account_id = $1
           AND t.created_at >= (d.day::timestamp AT TIME ZONE $2::text)
           AND t.created_at <  ((d.day + 1)::timestamp AT TIME ZONE $2::text))::text AS entry_count
  FROM days d
 CROSS JOIN opening o
 ORDER BY d.day`;

@Injectable()
export class TypeOrmBalanceHistoryRepository extends BalanceHistoryRepository {
  constructor(
    @InjectRepository(TransactionEntity)
    private readonly transactions: Repository<TransactionEntity>,
  ) {
    super();
  }

  async find(accountId: string, request: BalanceHistoryRequest): Promise<BalanceHistory | null> {
    let rows: BalanceHistoryRow[];
    try {
      rows = await this.transactions.manager.query(HISTORY_SQL, [
        accountId,
        request.timeZone,
        request.days,
      ]);
    } catch (error) {
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string } | undefined)?.code === PG_INVALID_PARAMETER_VALUE
      ) {
        throw new InvalidTimeZoneError();
      }
      throw error;
    }
    return toBalanceHistory(accountId, request.timeZone, rows);
  }
}

/** Exported for its unit test. Null when there are no rows, i.e. the account does not exist. */
export function toBalanceHistory(
  accountId: string,
  timeZone: string,
  rows: readonly BalanceHistoryRow[],
): BalanceHistory | null {
  const first = rows[0];
  if (!first) {
    return null;
  }
  return {
    accountId,
    currency: first.currency,
    timeZone,
    openingBalance: Money.fromCents(BigInt(first.opening_balance)),
    points: rows.map((row) => ({
      date: row.day,
      balance: Money.fromCents(BigInt(row.closing_balance)),
      entryCount: Number(row.entry_count),
    })),
  };
}
