import type { CacheCodec } from '../../../cache/cache.service';
import {
  enumValue,
  isRecord,
  moneyFromCentsString,
  parseJson,
  stringOf,
} from '../../../cache/codec-utils';
import { Currency } from '../../accounts/domain/account';
import type { BalanceSummary } from '../domain/transaction';

const FORMAT_VERSION = 1;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Serialization of an account summary. Every amount is a whole number of cents in a string. */
export const balanceSummaryCodec: CacheCodec<BalanceSummary> = {
  encode: (summary) =>
    JSON.stringify({
      v: FORMAT_VERSION,
      accountId: summary.accountId,
      currency: summary.currency,
      balance: summary.balance.cents.toString(),
      totalCredits: summary.totalCredits.cents.toString(),
      totalDebits: summary.totalDebits.cents.toString(),
      transactionCount: summary.transactionCount,
    }),

  decode: (raw) => {
    const parsed = parseJson(raw);
    if (!isRecord(parsed) || parsed.v !== FORMAT_VERSION) {
      return undefined;
    }
    const accountId = stringOf(parsed.accountId, 36);
    const currency = enumValue(Currency, parsed.currency);
    const balance = moneyFromCentsString(parsed.balance);
    const totalCredits = moneyFromCentsString(parsed.totalCredits);
    const totalDebits = moneyFromCentsString(parsed.totalDebits);
    const count = parsed.transactionCount;
    if (
      !accountId ||
      !UUID.test(accountId) ||
      !currency ||
      !balance ||
      !totalCredits ||
      !totalDebits ||
      typeof count !== 'number' ||
      !Number.isSafeInteger(count) ||
      count < 0
    ) {
      return undefined;
    }
    return { accountId, currency, balance, totalCredits, totalDebits, transactionCount: count };
  },
};
