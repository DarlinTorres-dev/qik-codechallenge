import { Money } from '../../../common/money/money';
import type { LedgerTransaction } from '../domain/transaction';
import type { TransactionEntity } from './transaction.entity';

export function toLedgerTransaction(entity: TransactionEntity): LedgerTransaction {
  return {
    id: entity.id,
    accountId: entity.accountId,
    type: entity.type,
    amount: Money.fromCents(entity.amount),
    balanceAfter: Money.fromCents(entity.balanceAfter),
    description: entity.description,
    idempotencyKey: entity.idempotencyKey,
    createdAt: entity.createdAt,
  };
}
