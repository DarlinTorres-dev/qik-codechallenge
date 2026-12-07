const DECIMAL = /^(0|[1-9]\d*)(?:\.(\d{1,2}))?$/;
const MAX_INTEGER_DIGITS = 13; // far below what the backend accepts; keeps typos from becoming absurd

export type AmountResult = { ok: true; amount: string } | { ok: false; message: string };

/**
 * Validates what the user typed as an amount and returns the exact decimal string to send
 * ("1500.5"). Never converts to a number. A comma is accepted as the decimal mark only when
 * there is no dot, so "1,500.50" is rejected rather than guessed at.
 */
export function parseAmountInput(text: string): AmountResult {
  const trimmed = text.trim();
  if (!trimmed) {
    return { ok: false, message: 'Ingresa un monto.' };
  }
  const normalized = trimmed.includes('.') ? trimmed : trimmed.replace(',', '.');
  const match = DECIMAL.exec(normalized);
  if (!match) {
    return { ok: false, message: 'Ingresa un monto válido, con hasta 2 decimales.' };
  }
  const whole = match[1] ?? '0';
  if (whole.length > MAX_INTEGER_DIGITS) {
    return { ok: false, message: 'El monto es demasiado grande.' };
  }
  if (/^0+(\.0+)?$/.test(normalized)) {
    return { ok: false, message: 'El monto debe ser mayor que cero.' };
  }
  return { ok: true, amount: normalized };
}
