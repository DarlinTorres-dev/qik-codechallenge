import { isValidTimeZone, MAX_HISTORY_DAYS } from './balance-history';

describe('isValidTimeZone', () => {
  it.each([
    'UTC',
    'America/Santo_Domingo',
    'America/Argentina/Buenos_Aires',
    'Asia/Tokyo',
    'Asia/Kolkata',
    'Pacific/Kiritimati',
    'Etc/GMT+4',
  ])('accepts the IANA name %s', (timeZone) => {
    expect(isValidTimeZone(timeZone)).toBe(true);
  });

  it.each([
    ['empty', ''],
    ['lowercase', 'utc'],
    ['lowercase city', 'america/santo_domingo'],
    // PostgreSQL reads these POSIX-style (sign inverted): they would silently shift every day.
    ['an abbreviation', 'EST'],
    ['a POSIX rule', 'EST5EDT'],
    ['an offset', '+04:00'],
    ['a bare GMT offset', 'GMT-4'],
    ['a name Intl does not know', 'America/Nowhere'],
    ['a made-up area', 'Mars/Olympus'],
    ['surrounding spaces', ' America/Santo_Domingo'],
    ['SQL after a valid name', "America/Santo_Domingo'; DROP TABLE transactions;--"],
    ['an absurdly long name', `America/${'A'.repeat(100)}`],
  ])('rejects %s', (_label, timeZone) => {
    expect(isValidTimeZone(timeZone)).toBe(false);
  });

  it('caps the history at a leap year', () => {
    expect(MAX_HISTORY_DAYS).toBe(366);
  });
});
