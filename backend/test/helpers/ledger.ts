import { INestApplication } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { graphql, type GraphqlResponse } from './graphql';

export interface TxView {
  id: string;
  accountId: string;
  type: 'CREDIT' | 'DEBIT';
  amount: string;
  balanceAfter: string;
  description: string | null;
  idempotencyKey: string | null;
  createdAt: string;
}

export const TX_FIELDS =
  'id accountId type amount balanceAfter description idempotencyKey createdAt';

/** A GraphQL string literal. */
export const lit = (value: string): string => JSON.stringify(value);

export interface RecordArgs {
  accountId: string;
  type: 'CREDIT' | 'DEBIT';
  /** Already a GraphQL literal, so tests can send things that are not strings (e.g. `5`). */
  amount: string;
  description?: string;
  idempotencyKey?: string;
}

export function recordMutation(args: RecordArgs): string {
  const parts = [
    `accountId: ${lit(args.accountId)}`,
    `type: ${args.type}`,
    `amount: ${args.amount}`,
  ];
  if (args.description !== undefined) {
    parts.push(`description: ${lit(args.description)}`);
  }
  if (args.idempotencyKey !== undefined) {
    parts.push(`idempotencyKey: ${lit(args.idempotencyKey)}`);
  }
  return `mutation { recordTransaction(input: { ${parts.join(', ')} }) { ${TX_FIELDS} } }`;
}

export type RecordResponse = GraphqlResponse<{ recordTransaction: TxView }>;

export const record = (
  app: INestApplication,
  token: string,
  args: Omit<RecordArgs, 'amount'> & { amount: string },
): Promise<RecordResponse> =>
  graphql<{ recordTransaction: TxView }>(
    app,
    recordMutation({ ...args, amount: lit(args.amount) }),
    token,
  );

/** The entry of a successful response; fails the test loudly with the GraphQL errors otherwise. */
export function entryOf(response: RecordResponse): TxView {
  const entry = response.data?.recordTransaction;
  if (!entry) {
    throw new Error(`recordTransaction failed: ${JSON.stringify(response.errors)}`);
  }
  return entry;
}

export const errorCode = (response: GraphqlResponse<unknown>): string | undefined =>
  response.errors?.[0]?.extensions?.code;

export interface DbEntry {
  id: string;
  type: 'CREDIT' | 'DEBIT';
  amount: string;
  balance_after: string;
  created_at: Date;
}

/** Entries of an account in the order they were applied (created_at, then id), straight from PostgreSQL. */
export function dbEntries(db: DataSource, accountId: string): Promise<DbEntry[]> {
  return db.query(
    `SELECT id, type, amount::text AS amount, balance_after::text AS balance_after, created_at
       FROM transactions WHERE account_id = $1 ORDER BY created_at ASC, id ASC`,
    [accountId],
  );
}

export async function dbBalance(db: DataSource, accountId: string): Promise<string> {
  const rows: { balance: string }[] = await db.query(
    'SELECT balance::text AS balance FROM accounts WHERE id = $1',
    [accountId],
  );
  return rows[0]?.balance ?? 'missing';
}

/**
 * Replays an account's entries from zero, in application order, and checks the ledger's own
 * arithmetic: every balance_after equals the running balance (computed here with bigint, an
 * implementation independent of Money), nothing ever goes negative, and the final running balance
 * is returned so the caller can compare it with the account row.
 */
export function replayChain(entries: DbEntry[]): { finalCents: bigint; problems: string[] } {
  let running = 0n;
  const problems: string[] = [];
  entries.forEach((entry, index) => {
    const amount = BigInt(entry.amount);
    running += entry.type === 'CREDIT' ? amount : -amount;
    if (BigInt(entry.balance_after) !== running) {
      problems.push(`entry #${index}: balance_after=${entry.balance_after}, replayed=${running}`);
    }
    if (running < 0n) {
      problems.push(`entry #${index}: negative running balance ${running}`);
    }
  });
  return { finalCents: running, problems };
}

/** "123.45" -> 12345n, for comparisons made outside Money. */
export function centsOf(decimal: string): bigint {
  const [whole = '0', fraction = ''] = decimal.split('.');
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}
