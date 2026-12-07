import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CreateAccountUseCase } from './application/create-account.use-case';
import { GetAccountBalanceUseCase } from './application/get-account-balance.use-case';
import { GetAccountUseCase } from './application/get-account.use-case';
import { ListAccountsUseCase } from './application/list-accounts.use-case';
import { AccountNumberGenerator, AccountRepository } from './domain/ports';
import { AccountEntity } from './infrastructure/account.entity';
import { CryptoAccountNumberGenerator } from './infrastructure/crypto-account-number.generator';
import { TypeOrmAccountRepository } from './infrastructure/typeorm-account.repository';
import { AccountsResolver } from './presentation/accounts.resolver';

@Module({
  imports: [TypeOrmModule.forFeature([AccountEntity])],
  providers: [
    { provide: AccountRepository, useClass: TypeOrmAccountRepository },
    { provide: AccountNumberGenerator, useClass: CryptoAccountNumberGenerator },
    CreateAccountUseCase,
    ListAccountsUseCase,
    GetAccountUseCase,
    GetAccountBalanceUseCase,
    AccountsResolver,
  ],
  // The ledger module (next block) will need to read and lock accounts.
  exports: [AccountRepository],
})
export class AccountsModule {}
