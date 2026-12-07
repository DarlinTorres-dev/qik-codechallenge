import type { CacheCodec } from '../../../cache/cache.service';
import {
  dateFromIso,
  enumValue,
  isRecord,
  moneyFromCentsString,
  parseJson,
  stringOf,
} from '../../../cache/codec-utils';
import { type Account, AccountStatus, AccountType, Currency } from '../domain/account';

const FORMAT_VERSION = 1;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Serialization of one user's account list. The owner is NOT stored: the decoder takes it from
 * the cache key's owner (the authenticated user), so a tampered payload can never hand an
 * account to somebody else. Money travels as whole cents in a string: exact, never a float.
 */
export function accountListCodec(ownerId: string): CacheCodec<Account[]> {
  return {
    encode: (accounts) =>
      JSON.stringify({
        v: FORMAT_VERSION,
        accounts: accounts.map((account) => ({
          id: account.id,
          accountNumber: account.accountNumber,
          name: account.name,
          type: account.type,
          currency: account.currency,
          balance: account.balance.cents.toString(),
          status: account.status,
          createdAt: account.createdAt.toISOString(),
          updatedAt: account.updatedAt.toISOString(),
        })),
      }),

    decode: (raw) => {
      const parsed = parseJson(raw);
      if (!isRecord(parsed) || parsed.v !== FORMAT_VERSION || !Array.isArray(parsed.accounts)) {
        return undefined;
      }
      const accounts: Account[] = [];
      for (const item of parsed.accounts as unknown[]) {
        if (!isRecord(item)) {
          return undefined;
        }
        const id = stringOf(item.id, 36);
        const accountNumber = stringOf(item.accountNumber, 12);
        const name = stringOf(item.name, 60);
        const type = enumValue(AccountType, item.type);
        const currency = enumValue(Currency, item.currency);
        const status = enumValue(AccountStatus, item.status);
        const balance = moneyFromCentsString(item.balance);
        const createdAt = dateFromIso(item.createdAt);
        const updatedAt = dateFromIso(item.updatedAt);
        if (
          !id ||
          !UUID.test(id) ||
          !accountNumber ||
          !name ||
          !type ||
          !currency ||
          !status ||
          !balance ||
          !createdAt ||
          !updatedAt
        ) {
          return undefined; // one bad element invalidates the whole entry: never a partial list
        }
        accounts.push({
          id,
          ownerId,
          accountNumber,
          name,
          type,
          currency,
          balance,
          status,
          createdAt,
          updatedAt,
        });
      }
      return accounts;
    },
  };
}
