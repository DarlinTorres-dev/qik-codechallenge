import { Field, ID, Int, ObjectType } from '@nestjs/graphql';
import { Currency } from '../../accounts/domain/account';
import type { BalanceHistory, BalancePoint } from '../domain/balance-history';

const MONEY_DESCRIPTION =
  'Decimal string with exactly two decimals, e.g. "1500.25". Never a float: amounts are exact.';

@ObjectType('BalancePoint')
export class BalancePointDto {
  @Field({ description: 'The calendar day in the requested time zone, as "YYYY-MM-DD".' })
  date!: string;

  @Field({
    description: `Balance at the END of that day (a day without entries keeps the previous balance). ${MONEY_DESCRIPTION}`,
  })
  balance!: string;

  @Field(() => Int, { description: 'Ledger entries recorded during that day.' })
  entryCount!: number;

  static from(point: BalancePoint): BalancePointDto {
    return Object.assign(new BalancePointDto(), {
      date: point.date,
      balance: point.balance.toString(),
      entryCount: point.entryCount,
    });
  }
}

@ObjectType('BalanceHistory')
export class BalanceHistoryDto {
  @Field(() => ID)
  accountId!: string;

  @Field(() => Currency)
  currency!: Currency;

  @Field({ description: 'The IANA time zone the days were cut in, as requested.' })
  timeZone!: string;

  @Field({
    description: `Balance when the first day shown begins: 0 if the account had no entries before it. ${MONEY_DESCRIPTION}`,
  })
  openingBalance!: string;

  @Field(() => [BalancePointDto], {
    description:
      'One point per day, oldest first, up to and including today. It never starts before the ' +
      'day the account was opened.',
  })
  points!: BalancePointDto[];

  static from(history: BalanceHistory): BalanceHistoryDto {
    return Object.assign(new BalanceHistoryDto(), {
      accountId: history.accountId,
      currency: history.currency,
      timeZone: history.timeZone,
      openingBalance: history.openingBalance.toString(),
      points: history.points.map((point) => BalancePointDto.from(point)),
    });
  }
}
