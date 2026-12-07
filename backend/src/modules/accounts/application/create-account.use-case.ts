import { Injectable } from '@nestjs/common';
import type { Account, AccountType, Currency } from '../domain/account';
import { AccountNumberTakenError } from '../domain/account.errors';
import { AccountNumberGenerator, AccountRepository } from '../domain/ports';

export interface CreateAccountCommand {
  /** From the verified JWT, never from client input. */
  ownerId: string;
  name: string;
  type: AccountType;
  currency: Currency;
}

/** With 9 x 10^10 possible numbers a collision is already rare; five tries make failure absurdly unlikely. */
const MAX_NUMBER_ATTEMPTS = 5;

@Injectable()
export class CreateAccountUseCase {
  constructor(
    private readonly accounts: AccountRepository,
    private readonly numbers: AccountNumberGenerator,
  ) {}

  async execute(command: CreateAccountCommand): Promise<Account> {
    for (let attempt = 1; attempt <= MAX_NUMBER_ATTEMPTS; attempt++) {
      try {
        // The UNIQUE constraint is the real guard: two concurrent requests may generate the same
        // number, and only the database can arbitrate. A collision just means "draw again".
        return await this.accounts.create({
          ownerId: command.ownerId,
          accountNumber: this.numbers.generate(),
          name: command.name.trim(),
          type: command.type,
          currency: command.currency,
        });
      } catch (error) {
        if (!(error instanceof AccountNumberTakenError)) {
          throw error;
        }
      }
    }
    // Not a DomainError: an unexpected failure the client only sees as a masked internal error.
    throw new Error(
      `Could not allocate a unique account number after ${MAX_NUMBER_ATTEMPTS} attempts`,
    );
  }
}
