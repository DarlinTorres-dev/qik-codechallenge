import { ParseUUIDPipe } from '@nestjs/common';
import { Args, ID, Int, Query, Resolver } from '@nestjs/graphql';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-request';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { GetBalanceHistoryUseCase } from '../application/get-balance-history.use-case';
import { BalanceHistoryDto } from './balance-history.type';

/**
 * Protected by the global JWT guard and scoped to the caller, like the rest of the ledger: the
 * owner is `@CurrentUser()` and no argument carries a user id. `days` and `timeZone` are checked by
 * the use case, which answers with stable error codes (INVALID_HISTORY_RANGE, INVALID_TIME_ZONE).
 */
@Resolver(() => BalanceHistoryDto)
export class BalanceHistoryResolver {
  constructor(private readonly getBalanceHistory: GetBalanceHistoryUseCase) {}

  @Query(() => BalanceHistoryDto, {
    name: 'balanceHistory',
    description:
      "The closing balance of each day of one of the caller's accounts, oldest first, for the last " +
      '`days` days (1-366, today included). `timeZone` is an IANA name such as "America/Santo_Domingo": ' +
      'it decides where each day ends. NOT_FOUND if the account is not theirs.',
  })
  async balanceHistory(
    @CurrentUser() user: AuthenticatedUser,
    @Args('accountId', { type: () => ID }, ParseUUIDPipe) accountId: string,
    @Args('days', { type: () => Int }) days: number,
    @Args('timeZone', { type: () => String }) timeZone: string,
  ): Promise<BalanceHistoryDto> {
    return BalanceHistoryDto.from(
      await this.getBalanceHistory.execute({ ownerId: user.id, accountId, days, timeZone }),
    );
  }
}
