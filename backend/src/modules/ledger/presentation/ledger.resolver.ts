import { ParseUUIDPipe } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-request';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { Money } from '../../../common/money/money';
import { UserRateLimit } from '../../../rate-limit/user-rate-limit.guard';
import { GetBalanceSummaryUseCase } from '../application/get-balance-summary.use-case';
import { ListTransactionsUseCase } from '../application/list-transactions.use-case';
import { RecordTransactionUseCase } from '../application/record-transaction.use-case';
import {
  BalanceSummaryDto,
  PaginationInput,
  RecordTransactionInput,
  TransactionDto,
  TransactionFilterInput,
  TransactionPageDto,
} from './transaction.type';

/**
 * Every operation is protected by the global JWT guard and scoped to the caller: the owner is
 * `@CurrentUser()` (from the verified token) and no argument carries a user id. Amounts come in
 * and go out as exact decimal strings; the resolver never turns them into a `number`.
 */
@Resolver(() => TransactionDto)
export class LedgerResolver {
  constructor(
    private readonly recordTransaction: RecordTransactionUseCase,
    private readonly listTransactions: ListTransactionsUseCase,
    private readonly getBalanceSummary: GetBalanceSummaryUseCase,
  ) {}

  @UserRateLimit()
  @Mutation(() => TransactionDto, {
    name: 'recordTransaction',
    description:
      "Credits or debits one of the caller's accounts, atomically. A debit larger than the balance fails " +
      'with INSUFFICIENT_FUNDS. NOT_FOUND if the account is not theirs.',
  })
  async record(
    @CurrentUser() user: AuthenticatedUser,
    @Args('input') input: RecordTransactionInput,
  ): Promise<TransactionDto> {
    const entry = await this.recordTransaction.execute({
      ownerId: user.id,
      accountId: input.accountId,
      type: input.type,
      amount: Money.parse(input.amount), // exact, strict; rejects anything but "123" / "123.4" / "123.45"
      description: input.description,
      idempotencyKey: input.idempotencyKey,
    });
    return TransactionDto.from(entry);
  }

  @Query(() => TransactionPageDto, {
    name: 'transactions',
    description:
      "Entries of one of the caller's accounts, newest first, with optional type and date filters. " +
      'pageSize is 1-100 (default 20).',
  })
  async transactions(
    @CurrentUser() user: AuthenticatedUser,
    @Args('accountId', { type: () => ID }, ParseUUIDPipe) accountId: string,
    @Args('filter', { nullable: true }) filter?: TransactionFilterInput,
    @Args('pagination', { nullable: true }) pagination?: PaginationInput,
  ): Promise<TransactionPageDto> {
    const page = await this.listTransactions.execute({
      ownerId: user.id,
      accountId,
      filter: {
        type: filter?.type,
        from: filter?.from,
        to: filter?.to,
      },
      page: { page: pagination?.page, pageSize: pagination?.pageSize },
    });
    return TransactionPageDto.from(page);
  }

  @Query(() => BalanceSummaryDto, {
    name: 'balanceSummary',
    description:
      'Current balance with the total credited, the total debited and the number of entries, ' +
      'read from one consistent snapshot. NOT_FOUND if the account is not theirs.',
  })
  async balanceSummary(
    @CurrentUser() user: AuthenticatedUser,
    @Args('accountId', { type: () => ID }, ParseUUIDPipe) accountId: string,
  ): Promise<BalanceSummaryDto> {
    return BalanceSummaryDto.from(await this.getBalanceSummary.execute(user.id, accountId));
  }
}
