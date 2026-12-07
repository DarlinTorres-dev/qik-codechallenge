import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AccountsModule } from '../accounts/accounts.module';
import { GetBalanceSummaryUseCase } from './application/get-balance-summary.use-case';
import { ListTransactionsUseCase } from './application/list-transactions.use-case';
import { RecordTransactionUseCase } from './application/record-transaction.use-case';
import { LedgerUnitOfWork, TransactionReadRepository } from './domain/ports';
import { TransactionEntity } from './infrastructure/transaction.entity';
import { TypeOrmLedgerUnitOfWork } from './infrastructure/typeorm-ledger.unit-of-work';
import { TypeOrmTransactionReadRepository } from './infrastructure/typeorm-transaction-read.repository';
import { LedgerResolver } from './presentation/ledger.resolver';

@Module({
  // AccountsModule exports AccountRepository: the ledger reuses its owner-scoped lookup.
  imports: [TypeOrmModule.forFeature([TransactionEntity]), AccountsModule],
  providers: [
    { provide: LedgerUnitOfWork, useClass: TypeOrmLedgerUnitOfWork },
    { provide: TransactionReadRepository, useClass: TypeOrmTransactionReadRepository },
    RecordTransactionUseCase,
    ListTransactionsUseCase,
    GetBalanceSummaryUseCase,
    LedgerResolver,
  ],
})
export class LedgerModule {}
