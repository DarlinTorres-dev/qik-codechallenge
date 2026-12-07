import { Injectable } from '@nestjs/common';
import type { Account } from '../domain/account';
import { AccountRepository } from '../domain/ports';

@Injectable()
export class ListAccountsUseCase {
  constructor(private readonly accounts: AccountRepository) {}

  /** Only the caller's own accounts: the owner id is the sole filter and comes from the JWT. */
  execute(ownerId: string): Promise<Account[]> {
    return this.accounts.findAllByOwner(ownerId);
  }
}
