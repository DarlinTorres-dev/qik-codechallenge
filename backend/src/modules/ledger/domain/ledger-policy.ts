import { InvalidMoneyError, type Money } from '../../../common/money/money';
import { type Account, AccountStatus } from '../../accounts/domain/account';
import {
  AccountNotActiveError,
  BalanceLimitExceededError,
  InsufficientFundsError,
  InvalidAmountError,
} from './ledger.errors';
import { TransactionType } from './transaction';

/**
 * The business rules of the ledger, pure and free of any framework or database: given the
 * account as it is RIGHT NOW (read under a row lock) it decides whether an operation is allowed
 * and what the balance becomes. All arithmetic is exact (`Money`, integer cents).
 */
export const LedgerPolicy = {
  /**
   * @returns the balance after applying the operation.
   * @throws InvalidAmountError       when the amount is zero (negative amounts cannot exist in Money)
   * @throws AccountNotActiveError    when the account is not ACTIVE
   * @throws InsufficientFundsError   for a debit larger than the current balance
   * @throws BalanceLimitExceededError for a credit beyond the representable maximum
   */
  apply(account: Pick<Account, 'status' | 'balance'>, type: TransactionType, amount: Money): Money {
    if (amount.isZero()) {
      throw new InvalidAmountError();
    }
    if (account.status !== AccountStatus.ACTIVE) {
      throw new AccountNotActiveError();
    }

    if (type === TransactionType.CREDIT) {
      try {
        return account.balance.add(amount);
      } catch (error) {
        if (error instanceof InvalidMoneyError) {
          throw new BalanceLimitExceededError();
        }
        throw error;
      }
    }

    // DEBIT: the balance can reach exactly zero but never go below it.
    if (account.balance.compareTo(amount) < 0) {
      throw new InsufficientFundsError();
    }
    return account.balance.subtract(amount);
  },
} as const;
