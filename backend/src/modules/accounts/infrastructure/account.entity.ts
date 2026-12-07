import {
  Check,
  Column,
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryGeneratedColumn,
  Unique,
  UpdateDateColumn,
} from 'typeorm';
import { bigintTransformer } from '../../../common/database/bigint.transformer';
import { AccountStatus, AccountType, Currency } from '../domain/account';
import type { UserEntity } from '../../users/infrastructure/user.entity';

@Entity('accounts')
@Unique('UQ_accounts_account_number', ['accountNumber'])
// Last line of defense against overdrafts: even a bug in the application code cannot persist
// a negative balance, the database itself refuses it.
@Check('CK_accounts_balance_non_negative', '"balance" >= 0')
// The application already validates these, but money data must not depend on every writer
// (scripts, future code, manual SQL) remembering to do so: PostgreSQL refuses them itself.
// Supporting another currency is a deliberate act: a new migration that widens this list.
@Check('CK_accounts_currency_supported', `"currency" IN ('DOP', 'USD')`)
// Exactly 12 digits and no leading zero. Format only: the Luhn check digit stays an application rule.
@Check('CK_accounts_account_number_format', `"account_number" ~ '^[1-9][0-9]{11}$'`)
// At least one non-whitespace character: rejects '', spaces, tabs and newlines only.
@Check('CK_accounts_name_not_blank', `"name" ~ '\\S'`)
export class AccountEntity {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('IDX_accounts_user_id')
  @Column({ name: 'user_id', type: 'uuid' })
  userId!: string;

  // Target given by name (not by class) so this module does not import the users module's
  // infrastructure. RESTRICT: a user that owns accounts can never be deleted by accident.
  @ManyToOne('UserEntity', { nullable: false, onDelete: 'RESTRICT' })
  @JoinColumn({ name: 'user_id', foreignKeyConstraintName: 'FK_accounts_user_id' })
  user?: UserEntity;

  @Column({ name: 'account_number', type: 'varchar', length: 12 })
  accountNumber!: string;

  @Column({ type: 'varchar', length: 60 })
  name!: string;

  @Column({ type: 'enum', enum: AccountType, enumName: 'account_type' })
  type!: AccountType;

  @Column({ type: 'char', length: 3 })
  currency!: Currency;

  /** Whole cents (BIGINT). Never a float or a decimal: see Money. */
  @Column({ type: 'bigint', default: 0, transformer: bigintTransformer })
  balance!: bigint;

  @Column({
    type: 'enum',
    enum: AccountStatus,
    enumName: 'account_status',
    default: AccountStatus.ACTIVE,
  })
  status!: AccountStatus;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'timestamptz' })
  updatedAt!: Date;
}
