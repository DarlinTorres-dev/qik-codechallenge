import { Field, ID, InputType, ObjectType, registerEnumType } from '@nestjs/graphql';
import { IsEnum, IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';
import { Trim } from '../../../common/validation/trim.decorator';
import { type Account, AccountStatus, AccountType, Currency } from '../domain/account';
import type { AccountBalance } from '../application/get-account-balance.use-case';

registerEnumType(AccountType, { name: 'AccountType' });
registerEnumType(AccountStatus, { name: 'AccountStatus' });
registerEnumType(Currency, { name: 'Currency', description: 'ISO 4217 currency of an account.' });

const MONEY_DESCRIPTION =
  'Decimal string with exactly two decimals, e.g. "1500.25". Never a float: amounts are exact.';

@ObjectType('Account')
export class AccountDto {
  @Field(() => ID)
  id!: string;

  @Field({ description: '12 digits, the last one is a Luhn check digit.' })
  accountNumber!: string;

  @Field()
  name!: string;

  @Field(() => AccountType)
  type!: AccountType;

  @Field(() => Currency)
  currency!: Currency;

  @Field({ description: `Current balance. ${MONEY_DESCRIPTION}` })
  balance!: string;

  @Field(() => AccountStatus)
  status!: AccountStatus;

  @Field()
  createdAt!: Date;

  @Field()
  updatedAt!: Date;

  /** The owner id is deliberately not exposed. */
  static from(account: Account): AccountDto {
    return Object.assign(new AccountDto(), {
      id: account.id,
      accountNumber: account.accountNumber,
      name: account.name,
      type: account.type,
      currency: account.currency,
      balance: account.balance.toString(),
      status: account.status,
      createdAt: account.createdAt,
      updatedAt: account.updatedAt,
    });
  }
}

@ObjectType('AccountBalance')
export class AccountBalanceDto {
  @Field(() => ID)
  accountId!: string;

  @Field({ description: `Current balance. ${MONEY_DESCRIPTION}` })
  balance!: string;

  @Field(() => Currency)
  currency!: Currency;

  static from(balance: AccountBalance): AccountBalanceDto {
    return Object.assign(new AccountBalanceDto(), {
      accountId: balance.accountId,
      balance: balance.balance.toString(),
      currency: balance.currency,
    });
  }
}

/** There is no `userId` here on purpose: the owner always comes from the access token. */
@InputType()
export class CreateAccountInput {
  @Field({ description: 'Friendly name, up to 60 characters. Trimmed; must not be blank.' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(60)
  name!: string;

  @Field(() => AccountType)
  @IsEnum(AccountType)
  type!: AccountType;

  @Field(() => Currency, { nullable: true, defaultValue: Currency.DOP })
  @IsOptional()
  @IsEnum(Currency)
  currency: Currency = Currency.DOP;
}
