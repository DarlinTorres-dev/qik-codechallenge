import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import { Money } from '../../../common/money/money';
import type { Account, NewAccount } from '../domain/account';
import { AccountNumberTakenError } from '../domain/account.errors';
import { AccountRepository } from '../domain/ports';
import { AccountEntity } from './account.entity';

const PG_UNIQUE_VIOLATION = '23505';
const ACCOUNT_NUMBER_CONSTRAINT = 'UQ_accounts_account_number';

@Injectable()
export class TypeOrmAccountRepository extends AccountRepository {
  constructor(
    @InjectRepository(AccountEntity) private readonly accounts: Repository<AccountEntity>,
  ) {
    super();
  }

  async create(newAccount: NewAccount): Promise<Account> {
    try {
      const saved = await this.accounts.save(
        this.accounts.create({
          userId: newAccount.ownerId,
          accountNumber: newAccount.accountNumber,
          name: newAccount.name,
          type: newAccount.type,
          currency: newAccount.currency,
          balance: 0n,
        }),
      );
      return toAccount(saved);
    } catch (error) {
      if (isAccountNumberCollision(error)) {
        throw new AccountNumberTakenError();
      }
      throw error;
    }
  }

  async findAllByOwner(ownerId: string): Promise<Account[]> {
    const entities = await this.accounts.find({
      where: { userId: ownerId },
      order: { createdAt: 'ASC', id: 'ASC' },
    });
    return entities.map(toAccount);
  }

  async findByIdAndOwner(id: string, ownerId: string): Promise<Account | null> {
    // Both conditions in ONE query: ownership cannot be forgotten by a caller.
    const entity = await this.accounts.findOneBy({ id, userId: ownerId });
    return entity ? toAccount(entity) : null;
  }
}

/** Shared with the ledger module, which reads accounts inside its own PostgreSQL transaction. */
export function toAccount(entity: AccountEntity): Account {
  return {
    id: entity.id,
    ownerId: entity.userId,
    accountNumber: entity.accountNumber,
    name: entity.name,
    type: entity.type,
    currency: entity.currency,
    balance: Money.fromCents(entity.balance),
    status: entity.status,
    createdAt: entity.createdAt,
    updatedAt: entity.updatedAt,
  };
}

function isAccountNumberCollision(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) {
    return false;
  }
  const driverError = error.driverError as { code?: string; constraint?: string } | undefined;
  return (
    driverError?.code === PG_UNIQUE_VIOLATION &&
    driverError.constraint === ACCOUNT_NUMBER_CONSTRAINT
  );
}
