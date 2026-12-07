import { Field, ID, InputType, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import {
  IsDate,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { Trim } from '../../../common/validation/trim.decorator';
import { Currency } from '../../accounts/domain/account';
import {
  type BalanceSummary,
  type LedgerTransaction,
  TransactionType,
  type TransactionPage,
} from '../domain/transaction';

registerEnumType(TransactionType, {
  name: 'TransactionType',
  description: 'CREDIT adds money to the account, DEBIT takes money out.',
});

const MONEY_DESCRIPTION =
  'Decimal string with exactly two decimals, e.g. "1500.25". Never a float: amounts are exact.';

@ObjectType('Transaction')
export class TransactionDto {
  @Field(() => ID)
  id!: string;

  @Field(() => ID)
  accountId!: string;

  @Field(() => TransactionType)
  type!: TransactionType;

  @Field({
    description: `Always positive; the direction comes from \`type\`. ${MONEY_DESCRIPTION}`,
  })
  amount!: string;

  @Field({ description: `Account balance right after this entry. ${MONEY_DESCRIPTION}` })
  balanceAfter!: string;

  @Field(() => String, { nullable: true })
  description!: string | null;

  @Field(() => String, { nullable: true })
  idempotencyKey!: string | null;

  @Field()
  createdAt!: Date;

  static from(entry: LedgerTransaction): TransactionDto {
    return Object.assign(new TransactionDto(), {
      id: entry.id,
      accountId: entry.accountId,
      type: entry.type,
      amount: entry.amount.toString(),
      balanceAfter: entry.balanceAfter.toString(),
      description: entry.description,
      idempotencyKey: entry.idempotencyKey,
      createdAt: entry.createdAt,
    });
  }
}

@ObjectType('TransactionPage')
export class TransactionPageDto {
  @Field(() => [TransactionDto], { description: 'Newest first.' })
  items!: TransactionDto[];

  @Field(() => Int, { description: 'Entries matching the filter, across all pages.' })
  totalCount!: number;

  @Field(() => Int)
  page!: number;

  @Field(() => Int)
  pageSize!: number;

  @Field()
  hasNextPage!: boolean;

  static from(result: TransactionPage): TransactionPageDto {
    return Object.assign(new TransactionPageDto(), {
      items: result.items.map((entry) => TransactionDto.from(entry)),
      totalCount: result.totalCount,
      page: result.page,
      pageSize: result.pageSize,
      hasNextPage: result.hasNextPage,
    });
  }
}

@ObjectType('BalanceSummary')
export class BalanceSummaryDto {
  @Field(() => ID)
  accountId!: string;

  @Field(() => Currency)
  currency!: Currency;

  @Field({ description: `Current balance (= totalCredits - totalDebits). ${MONEY_DESCRIPTION}` })
  balance!: string;

  @Field({ description: `Sum of every CREDIT. ${MONEY_DESCRIPTION}` })
  totalCredits!: string;

  @Field({ description: `Sum of every DEBIT. ${MONEY_DESCRIPTION}` })
  totalDebits!: string;

  @Field(() => Int)
  transactionCount!: number;

  static from(summary: BalanceSummary): BalanceSummaryDto {
    return Object.assign(new BalanceSummaryDto(), {
      accountId: summary.accountId,
      currency: summary.currency,
      balance: summary.balance.toString(),
      totalCredits: summary.totalCredits.toString(),
      totalDebits: summary.totalDebits.toString(),
      transactionCount: summary.transactionCount,
    });
  }
}

/** There is no user id here on purpose: the owner always comes from the access token. */
@InputType()
export class RecordTransactionInput {
  @Field(() => ID)
  @IsUUID()
  accountId!: string;

  @Field(() => TransactionType)
  @IsEnum(TransactionType)
  type!: TransactionType;

  // A STRING, never a number: parsed exactly by Money in the resolver. The cap only stops absurdly
  // long inputs; the real format and range checks are Money's.
  @Field({ description: `Must be greater than zero. ${MONEY_DESCRIPTION}` })
  @IsString()
  @MaxLength(32)
  amount!: string;

  @Field(() => String, { nullable: true, description: 'Up to 140 characters. Trimmed.' })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(140)
  description?: string;

  @Field(() => String, {
    nullable: true,
    description:
      'Makes the request safe to retry: 8-64 characters of A-Z a-z 0-9 . _ : -. The same key with the ' +
      'same content returns the original entry; with different content it is an IDEMPOTENCY_CONFLICT.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9._:-]{8,64}$/, {
    message: 'idempotencyKey must be 8-64 characters of A-Z a-z 0-9 . _ : -',
  })
  idempotencyKey?: string;
}

@InputType()
export class TransactionFilterInput {
  @Field(() => TransactionType, { nullable: true })
  @IsOptional()
  @IsEnum(TransactionType)
  type?: TransactionType;

  @Field(() => Date, { nullable: true, description: 'Inclusive lower bound (ISO 8601).' })
  @IsOptional()
  @IsDate()
  from?: Date;

  @Field(() => Date, {
    nullable: true,
    description:
      'Inclusive upper bound (ISO 8601), to the millisecond: entries created at any moment within ' +
      'that millisecond are included, so a createdAt returned by the API can be reused as is.',
  })
  @IsOptional()
  @IsDate()
  to?: Date;
}

@InputType()
export class PaginationInput {
  @Field(() => Int, { defaultValue: 1, description: '1-based.' })
  @IsInt()
  @Min(1)
  page: number = 1;

  @Field(() => Int, { defaultValue: 20, description: 'Between 1 and 100.' })
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize: number = 20;
}
