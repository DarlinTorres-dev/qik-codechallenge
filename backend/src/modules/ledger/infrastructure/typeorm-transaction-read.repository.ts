import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Money } from '../../../common/money/money';
import { exclusiveEndOfMillisecond } from '../domain/date-bounds';
import { TransactionReadRepository } from '../domain/ports';
import type {
  BalanceSummary,
  PageRequest,
  TransactionFilter,
  TransactionPage,
} from '../domain/transaction';
import { TransactionEntity } from './transaction.entity';
import { toLedgerTransaction } from './transaction.mapper';
import type { Currency } from '../../accounts/domain/account';

interface SummaryRow {
  account_id: string;
  currency: Currency;
  balance: string;
  total_credits: string;
  total_debits: string;
  transaction_count: string;
}

@Injectable()
export class TypeOrmTransactionReadRepository extends TransactionReadRepository {
  constructor(
    @InjectRepository(TransactionEntity)
    private readonly transactions: Repository<TransactionEntity>,
  ) {
    super();
  }

  async findPage(
    accountId: string,
    filter: TransactionFilter,
    { page, pageSize }: PageRequest,
  ): Promise<TransactionPage> {
    const query = this.transactions
      .createQueryBuilder('t')
      .where('t.accountId = :accountId', { accountId });
    if (filter.type) {
      query.andWhere('t.type = :type', { type: filter.type });
    }
    if (filter.from) {
      query.andWhere('t.createdAt >= :from', { from: filter.from });
    }
    if (filter.to) {
      // Inclusive "to" at the millisecond precision callers have: `created_at` keeps microseconds,
      // so `<= to` would exclude an entry from the very millisecond the API reported for it.
      const exclusiveEnd = exclusiveEndOfMillisecond(filter.to);
      if (exclusiveEnd) {
        query.andWhere('t.createdAt < :exclusiveEnd', { exclusiveEnd });
      } // null: "to" is the latest representable instant, so there is nothing to cut off
    }

    const [entities, totalCount] = await query
      .orderBy('t.createdAt', 'DESC')
      .addOrderBy('t.id', 'DESC') // same order as the index: stable pages even with equal timestamps
      .skip((page - 1) * pageSize)
      .take(pageSize)
      .getManyAndCount();

    return {
      items: entities.map(toLedgerTransaction),
      totalCount,
      page,
      pageSize,
      hasNextPage: page * pageSize < totalCount,
    };
  }

  async summarize(accountId: string): Promise<BalanceSummary | null> {
    // ONE statement: the balance and the totals come from the same snapshot, so they cannot
    // disagree because of an operation committing in between. SUM runs in PostgreSQL's exact
    // numeric type and travels as text, so no JavaScript number ever touches an amount.
    const rows: SummaryRow[] = await this.transactions.manager.query(
      `SELECT a.id AS account_id,
              a.currency AS currency,
              a.balance::text AS balance,
              COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'CREDIT'), 0)::text AS total_credits,
              COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'DEBIT'), 0)::text AS total_debits,
              COUNT(t.id)::text AS transaction_count
         FROM accounts a
         LEFT JOIN transactions t ON t.account_id = a.id
        WHERE a.id = $1
        GROUP BY a.id`,
      [accountId],
    );
    const row = rows[0];
    if (!row) {
      return null;
    }
    return {
      accountId: row.account_id,
      currency: row.currency,
      balance: Money.fromCents(BigInt(row.balance)),
      totalCredits: Money.fromCents(BigInt(row.total_credits)),
      totalDebits: Money.fromCents(BigInt(row.total_debits)),
      transactionCount: Number(row.transaction_count),
    };
  }
}
