import type { ValueTransformer } from 'typeorm';

/**
 * PostgreSQL BIGINT <-> JavaScript bigint.
 *
 * The `pg` driver returns BIGINT as a string (a JS `number` would silently lose precision above
 * 2^53), so reads convert that string to `bigint` and writes send it back as a string.
 *
 * Writes are strict on purpose. The only accepted values are:
 *  - `bigint`            -> sent to PostgreSQL as its exact decimal string;
 *  - `null`/`undefined`  -> left untouched (TypeORM uses them for NULL and for omitted columns).
 * Anything else, notably a `number` (or a numeric `string`), is rejected: a float can already have
 * lost cents before it gets here (`0.1 + 0.2`, or any value above 2^53), and persisting it would
 * make the damage permanent. The error names the received type, never the value.
 */
export const bigintTransformer: ValueTransformer = {
  to: (value: unknown): string | null | undefined => {
    if (value === null || value === undefined) {
      return value;
    }
    if (typeof value === 'bigint') {
      return value.toString();
    }
    throw new TypeError(
      `Monetary BIGINT columns only accept bigint, null or undefined; received ${describeType(value)}. ` +
        'Convert amounts with Money (cents as bigint), never with a number.',
    );
  },
  from: (value: string | null | undefined): bigint | null | undefined =>
    typeof value === 'string' ? BigInt(value) : value,
};

function describeType(value: unknown): string {
  return Array.isArray(value) ? 'array' : typeof value;
}
