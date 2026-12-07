import { Injectable } from '@nestjs/common';
import { AccountRepository } from '../../accounts/domain/ports';
import { AccountNotFoundError } from '../../accounts/domain/account.errors';
import { InvalidDateRangeError, InvalidPaginationError } from '../domain/ledger.errors';
import { TransactionReadRepository } from '../domain/ports';
import type { PageRequest, TransactionFilter, TransactionPage } from '../domain/transaction';

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;

export interface ListTransactionsQuery {
  /** From the verified JWT, never from client input. */
  ownerId: string;
  accountId: string;
  filter?: TransactionFilter;
  page?: Partial<PageRequest>;
}

@Injectable()
export class ListTransactionsUseCase {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly transactions: TransactionReadRepository,
  ) {}

  /** @throws AccountNotFoundError for a missing account AND for one owned by someone else. */
  async execute(query: ListTransactionsQuery): Promise<TransactionPage> {
    const filter = query.filter ?? {};
    const page = query.page?.page ?? 1;
    const pageSize = query.page?.pageSize ?? DEFAULT_PAGE_SIZE;

    if (
      !Number.isInteger(page) ||
      page < 1 ||
      !Number.isInteger(pageSize) ||
      pageSize < 1 ||
      pageSize > MAX_PAGE_SIZE
    ) {
      throw new InvalidPaginationError();
    }
    if (filter.from && filter.to && filter.from.getTime() > filter.to.getTime()) {
      throw new InvalidDateRangeError();
    }

    // Ownership first, in one owner-scoped query: only then are the entries of that account read.
    const account = await this.accounts.findByIdAndOwner(query.accountId, query.ownerId);
    if (!account) {
      throw new AccountNotFoundError();
    }
    return this.transactions.findPage(account.id, filter, { page, pageSize });
  }
}
