import {
  Check,
  Column,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
} from 'typeorm';
import { bigintTransformer } from '../../../common/database/bigint.transformer';
import type { AccountEntity } from '../../accounts/infrastructure/account.entity';
import { TransactionType } from '../domain/transaction';

/**
 * The ledger: one row per credit or debit, append-only (the migration also installs a trigger
 * that refuses UPDATE and DELETE, so no writer at all can rewrite history).
 */
@Entity('transactions')
// A zero or negative movement is meaningless: the direction is carried by `type`.
@Check('CK_transactions_amount_positive', '"amount" > 0')
// Defense in depth with the accounts CHECK: no entry may record a negative resulting balance.
@Check('CK_transactions_balance_after_non_negative', '"balance_after" >= 0')
@Check('CK_transactions_description_not_blank', `"description" IS NULL OR "description" ~ '\\S'`)
@Check(
  'CK_transactions_idempotency_key_length',
  `"idempotency_key" IS NULL OR char_length("idempotency_key") BETWEEN 8 AND 64`,
)
// One key per account. NULL keys are never equal to each other, so unkeyed entries are unrestricted.
@Unique('UQ_transactions_account_idempotency_key', ['accountId', 'idempotencyKey'])
// Serves the listing (newest first) and its date filters. TypeORM cannot express DESC columns, so
// the index is created by hand in the migration and excluded from TypeORM's schema comparison.
// Declared by name only with `synchronize: false`: "this index exists, the migration owns it".
@Index('IDX_transactions_account_created_id', { synchronize: false })
export class TransactionEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ name: 'account_id', type: 'uuid' })
  accountId!: string;

  // Target given by name so this module does not import the accounts module's entity file.
  // RESTRICT: an account with history can never be deleted.
  @ManyToOne('AccountEntity', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'account_id', foreignKeyConstraintName: 'FK_transactions_account_id' })
  account?: AccountEntity;

  @Column({ type: 'enum', enum: TransactionType, enumName: 'transaction_type' })
  type!: TransactionType;

  /** Whole cents (BIGINT), strictly positive. */
  @Column({ type: 'bigint', transformer: bigintTransformer })
  amount!: bigint;

  /** Whole cents (BIGINT): the account balance right after this entry. */
  @Column({ name: 'balance_after', type: 'bigint', transformer: bigintTransformer })
  balanceAfter!: bigint;

  @Column({ type: 'varchar', length: 140, nullable: true })
  description!: string | null;

  @Column({ name: 'idempotency_key', type: 'varchar', length: 64, nullable: true })
  idempotencyKey!: string | null;

  // clock_timestamp() (real time at the INSERT) instead of now() (start of the transaction): an
  // operation that waited for the account lock must not be stamped EARLIER than the one that
  // finished before it, otherwise the history order would disagree with the balance chain.
  @Column({
    name: 'created_at',
    type: 'timestamptz',
    default: () => 'clock_timestamp()',
  })
  createdAt!: Date;
}
