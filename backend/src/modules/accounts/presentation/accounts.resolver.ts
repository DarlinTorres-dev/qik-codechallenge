import { ParseUUIDPipe } from '@nestjs/common';
import { Args, ID, Mutation, Query, Resolver } from '@nestjs/graphql';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-request';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { UserRateLimit } from '../../../rate-limit/user-rate-limit.guard';
import { CreateAccountUseCase } from '../application/create-account.use-case';
import { GetAccountBalanceUseCase } from '../application/get-account-balance.use-case';
import { GetAccountUseCase } from '../application/get-account.use-case';
import { ListAccountsUseCase } from '../application/list-accounts.use-case';
import { AccountBalanceDto, AccountDto, CreateAccountInput } from './account.type';

/**
 * Every operation here is protected by the global JWT guard and scoped to the caller:
 * the owner is `@CurrentUser()` (from the verified token). No resolver accepts a user id.
 * Ids passed by the client are validated as UUIDs before they reach the database.
 */
@Resolver(() => AccountDto)
export class AccountsResolver {
  constructor(
    private readonly createAccount: CreateAccountUseCase,
    private readonly listAccounts: ListAccountsUseCase,
    private readonly getAccount: GetAccountUseCase,
    private readonly getAccountBalance: GetAccountBalanceUseCase,
  ) {}

  @UserRateLimit()
  @Mutation(() => AccountDto, {
    name: 'createAccount',
    description: 'Opens a new account, with a zero balance, for the caller.',
  })
  async openAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Args('input') input: CreateAccountInput,
  ): Promise<AccountDto> {
    const account = await this.createAccount.execute({
      ownerId: user.id,
      name: input.name,
      type: input.type,
      currency: input.currency,
    });
    return AccountDto.from(account);
  }

  @Query(() => [AccountDto], { description: "The caller's accounts, oldest first." })
  async accounts(@CurrentUser() user: AuthenticatedUser): Promise<AccountDto[]> {
    return (await this.listAccounts.execute(user.id)).map((account) => AccountDto.from(account));
  }

  @Query(() => AccountDto, {
    description: "One of the caller's accounts. NOT_FOUND if it does not exist or is not theirs.",
  })
  async account(
    @CurrentUser() user: AuthenticatedUser,
    @Args('id', { type: () => ID }, ParseUUIDPipe) id: string,
  ): Promise<AccountDto> {
    return AccountDto.from(await this.getAccount.execute(user.id, id));
  }

  @Query(() => AccountBalanceDto, {
    description: "Current balance of one of the caller's accounts. NOT_FOUND if it is not theirs.",
  })
  async accountBalance(
    @CurrentUser() user: AuthenticatedUser,
    @Args('accountId', { type: () => ID }, ParseUUIDPipe) accountId: string,
  ): Promise<AccountBalanceDto> {
    return AccountBalanceDto.from(await this.getAccountBalance.execute(user.id, accountId));
  }
}
