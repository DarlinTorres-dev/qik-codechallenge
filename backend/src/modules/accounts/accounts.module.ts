import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CacheService } from '../../cache/cache.service';
import { RateLimitModule } from '../../rate-limit/rate-limit.module';
import { CreateAccountUseCase } from './application/create-account.use-case';
import { GetAccountBalanceUseCase } from './application/get-account-balance.use-case';
import { GetAccountUseCase } from './application/get-account.use-case';
import { ListAccountsUseCase } from './application/list-accounts.use-case';
import { AccountNumberGenerator, AccountRepository } from './domain/ports';
import { AccountEntity } from './infrastructure/account.entity';
import { CachedAccountRepository } from './infrastructure/cached-account.repository';
import { CryptoAccountNumberGenerator } from './infrastructure/crypto-account-number.generator';
import { TypeOrmAccountRepository } from './infrastructure/typeorm-account.repository';
import { AccountsResolver } from './presentation/accounts.resolver';

@Module({
  imports: [TypeOrmModule.forFeature([AccountEntity]), RateLimitModule],
  providers: [
    TypeOrmAccountRepository,
    {
      // The port is served by the cached decorator; PostgreSQL stays behind it.
      provide: AccountRepository,
      inject: [TypeOrmAccountRepository, CacheService],
      useFactory: (inner: TypeOrmAccountRepository, cache: CacheService) =>
        new CachedAccountRepository(inner, cache),
    },
    { provide: AccountNumberGenerator, useClass: CryptoAccountNumberGenerator },
    CreateAccountUseCase,
    ListAccountsUseCase,
    GetAccountUseCase,
    GetAccountBalanceUseCase,
    AccountsResolver,
  ],
  // The ledger module reads accounts through the same (owner-scoped) port.
  exports: [AccountRepository],
})
export class AccountsModule {}
