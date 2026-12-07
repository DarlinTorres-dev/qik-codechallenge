import { Injectable } from '@nestjs/common';
import type { Account } from '../domain/account';
import { AccountNotFoundError } from '../domain/account.errors';
import { AccountRepository } from '../domain/ports';

@Injectable()
export class GetAccountUseCase {
  constructor(private readonly accounts: AccountRepository) {}

  /** @throws AccountNotFoundError for a missing account AND for one owned by someone else. */
  async execute(ownerId: string, accountId: string): Promise<Account> {
    const account = await this.accounts.findByIdAndOwner(accountId, ownerId);
    if (!account) {
      throw new AccountNotFoundError();
    }
    return account;
  }
}
