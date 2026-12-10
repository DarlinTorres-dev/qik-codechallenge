import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { CacheService } from '../../cache/cache.service';
import type { EnvironmentVariables } from '../../config/env.validation';
import { RateLimitModule } from '../../rate-limit/rate-limit.module';
import { AccountsModule } from '../accounts/accounts.module';
import { GetBalanceHistoryUseCase } from './application/get-balance-history.use-case';
import { GetBalanceSummaryUseCase } from './application/get-balance-summary.use-case';
import { ListTransactionsUseCase } from './application/list-transactions.use-case';
import { RecordTransactionUseCase } from './application/record-transaction.use-case';
import {
  BalanceHistoryRepository,
  LedgerCacheInvalidator,
  LedgerUnitOfWork,
  TransactionReadRepository,
} from './domain/ports';
import { CachedTransactionReadRepository } from './infrastructure/cached-transaction-read.repository';
import { RedisLedgerCacheInvalidator } from './infrastructure/redis-ledger-cache-invalidator';
import { TransactionEntity } from './infrastructure/transaction.entity';
import { TypeOrmBalanceHistoryRepository } from './infrastructure/typeorm-balance-history.repository';
import { TypeOrmLedgerUnitOfWork } from './infrastructure/typeorm-ledger.unit-of-work';
import { TypeOrmTransactionReadRepository } from './infrastructure/typeorm-transaction-read.repository';
import { BalanceHistoryResolver } from './presentation/balance-history.resolver';
import { LedgerResolver } from './presentation/ledger.resolver';

@Module({
  // AccountsModule exports AccountRepository: the ledger reuses its owner-scoped lookup.
  imports: [TypeOrmModule.forFeature([TransactionEntity]), AccountsModule, RateLimitModule],
  providers: [
    {
      provide: LedgerUnitOfWork,
      inject: [DataSource, ConfigService],
      useFactory: (dataSource: DataSource, config: ConfigService<EnvironmentVariables, true>) =>
        new TypeOrmLedgerUnitOfWork(
          dataSource,
          config.get('LEDGER_LOCK_TIMEOUT_MS', { infer: true }),
        ),
    },
    TypeOrmTransactionReadRepository,
    {
      // The port is served by the cached decorator; PostgreSQL stays behind it.
      provide: TransactionReadRepository,
      inject: [TypeOrmTransactionReadRepository, CacheService],
      useFactory: (inner: TypeOrmTransactionReadRepository, cache: CacheService) =>
        new CachedTransactionReadRepository(inner, cache),
    },
    // The balance history is read straight from PostgreSQL (no cache): see TypeOrmBalanceHistoryRepository.
    { provide: BalanceHistoryRepository, useClass: TypeOrmBalanceHistoryRepository },
    { provide: LedgerCacheInvalidator, useClass: RedisLedgerCacheInvalidator },
    RecordTransactionUseCase,
    ListTransactionsUseCase,
    GetBalanceSummaryUseCase,
    GetBalanceHistoryUseCase,
    LedgerResolver,
    BalanceHistoryResolver,
  ],
})
export class LedgerModule {}
