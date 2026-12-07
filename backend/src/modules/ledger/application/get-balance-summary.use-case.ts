import { Injectable } from '@nestjs/common';
import { AccountNotFoundError } from '../../accounts/domain/account.errors';
import { AccountRepository } from '../../accounts/domain/ports';
import { TransactionReadRepository } from '../domain/ports';
import type { BalanceSummary } from '../domain/transaction';

@Injectable()
export class GetBalanceSummaryUseCase {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly transactions: TransactionReadRepository,
  ) {}

  /** @throws AccountNotFoundError for a missing account AND for one owned by someone else. */
  async execute(ownerId: string, accountId: string): Promise<BalanceSummary> {
    const account = await this.accounts.findByIdAndOwner(accountId, ownerId);
    if (!account) {
      throw new AccountNotFoundError();
    }
    const summary = await this.transactions.summarize(account.id);
    if (!summary) {
      throw new AccountNotFoundError(); // the account vanished between the two reads
    }
    return summary;
  }
}
