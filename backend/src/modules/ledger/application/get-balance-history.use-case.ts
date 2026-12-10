import { Injectable } from '@nestjs/common';
import { AccountNotFoundError } from '../../accounts/domain/account.errors';
import { AccountRepository } from '../../accounts/domain/ports';
import { type BalanceHistory, isValidTimeZone, MAX_HISTORY_DAYS } from '../domain/balance-history';
import { InvalidHistoryRangeError, InvalidTimeZoneError } from '../domain/ledger.errors';
import { BalanceHistoryRepository } from '../domain/ports';

export interface GetBalanceHistoryQuery {
  /** From the verified JWT, never from client input. */
  ownerId: string;
  accountId: string;
  days: number;
  timeZone: string;
}

@Injectable()
export class GetBalanceHistoryUseCase {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly history: BalanceHistoryRepository,
  ) {}

  /**
   * @throws InvalidHistoryRangeError, InvalidTimeZoneError for bad input (checked before anything is read).
   * @throws AccountNotFoundError for a missing account AND for one owned by someone else.
   */
  async execute(query: GetBalanceHistoryQuery): Promise<BalanceHistory> {
    const { days, timeZone } = query;
    if (!Number.isInteger(days) || days < 1 || days > MAX_HISTORY_DAYS) {
      throw new InvalidHistoryRangeError();
    }
    if (!isValidTimeZone(timeZone)) {
      throw new InvalidTimeZoneError();
    }

    // Ownership first, in one owner-scoped query: only then is the history of that account read.
    const account = await this.accounts.findByIdAndOwner(query.accountId, query.ownerId);
    if (!account) {
      throw new AccountNotFoundError();
    }
    const history = await this.history.find(account.id, { days, timeZone });
    if (!history) {
      throw new AccountNotFoundError(); // the account vanished between the two reads
    }
    return history;
  }
}
