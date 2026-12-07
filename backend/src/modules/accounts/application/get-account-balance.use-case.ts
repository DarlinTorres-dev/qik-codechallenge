import { Injectable } from '@nestjs/common';
import type { Money } from '../../../common/money/money';
import type { Currency } from '../domain/account';
import { GetAccountUseCase } from './get-account.use-case';

export interface AccountBalance {
  accountId: string;
  balance: Money;
  currency: Currency;
}

@Injectable()
export class GetAccountBalanceUseCase {
  constructor(private readonly getAccount: GetAccountUseCase) {}

  /** @throws AccountNotFoundError for a missing account AND for one owned by someone else. */
  async execute(ownerId: string, accountId: string): Promise<AccountBalance> {
    const account = await this.getAccount.execute(ownerId, accountId);
    return { accountId: account.id, balance: account.balance, currency: account.currency };
  }
}
