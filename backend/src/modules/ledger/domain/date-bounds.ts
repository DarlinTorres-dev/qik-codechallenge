/** Largest instant a JavaScript Date can represent (+275760-09-13T00:00:00.000Z), in milliseconds. */
const MAX_DATE_MS = 8_640_000_000_000_000;

/**
 * Turns an INCLUSIVE upper bound given with millisecond precision into the EXCLUSIVE bound
 * `to + 1 ms`, to be used as `created_at < bound`.
 *
 * Why: PostgreSQL stores `created_at` with microsecond precision but JavaScript Dates (and the
 * `createdAt` values the API returns) only have milliseconds. Comparing `created_at <= to` would
 * drop an entry stamped 12:00:00.123456 when the caller asks for `to = 12:00:00.123`, even if that
 * `to` is exactly the `createdAt` the API returned for it. With `created_at < to + 1 ms` every
 * microsecond inside the millisecond named by `to` is included.
 *
 * @returns the exclusive bound, or `null` when `to` is the largest instant a Date can hold: `to + 1 ms`
 *          would overflow (it becomes an Invalid Date), and nothing representable lies beyond it,
 *          so the caller simply applies no upper bound.
 * @throws RangeError for an Invalid Date (the input validation rejects those before they get here).
 */
export function exclusiveEndOfMillisecond(to: Date): Date | null {
  const instant = to.getTime();
  if (Number.isNaN(instant)) {
    throw new RangeError('The upper bound is not a valid date');
  }
  return instant >= MAX_DATE_MS ? null : new Date(instant + 1);
}
