export const ACCOUNT_NUMBER_LENGTH = 12;
const PAYLOAD_LENGTH = ACCOUNT_NUMBER_LENGTH - 1;

/**
 * Luhn check digit for a numeric payload: the digit that makes the whole number pass the Luhn
 * checksum. It catches single-digit typos and most adjacent swaps when someone types an
 * account number by hand (useful once transfers exist), at no cost.
 */
export function luhnCheckDigit(payload: string): number {
  let sum = 0;
  // Walk from the rightmost payload digit; it is doubled because the check digit will sit to
  // its right and take the "not doubled" position.
  for (let index = payload.length - 1, double = true; index >= 0; index--, double = !double) {
    let digit = Number(payload[index]);
    if (double) {
      digit *= 2;
      if (digit > 9) {
        digit -= 9;
      }
    }
    sum += digit;
  }
  return (10 - (sum % 10)) % 10;
}

/** True for a 12-digit numeric string whose last digit is the Luhn check digit of the rest. */
export function isValidAccountNumber(value: string): boolean {
  return (
    new RegExp(`^\\d{${ACCOUNT_NUMBER_LENGTH}}$`).test(value) &&
    luhnCheckDigit(value.slice(0, PAYLOAD_LENGTH)) === Number(value[PAYLOAD_LENGTH])
  );
}

/**
 * Builds an account number: 11 random digits (the first one is never 0) plus a check digit.
 * `randomDigit` must return an integer 0-9 from a cryptographically secure source in
 * production; it is a parameter so the logic stays pure and testable.
 */
export function generateAccountNumber(randomDigit: () => number): string {
  const digits = Array.from({ length: PAYLOAD_LENGTH }, () => randomDigit());
  digits[0] = 1 + ((digits[0] ?? 0) % 9);
  const payload = digits.join('');
  return `${payload}${luhnCheckDigit(payload)}`;
}
