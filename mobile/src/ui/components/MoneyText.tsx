import type { Currency } from '../../domain/types';
import { formatMoney } from '../../domain/money';
import { Typography, type TypographyProps } from './Typography';

const SIGNS = { credit: '+', debit: '−' } as const;

interface MoneyTextProps extends Omit<TypographyProps, 'children'> {
  /** Exact decimal string from the API; it is formatted, never converted to a number. */
  amount: string;
  currency: Currency;
  /** Prefixes the direction of a movement: "+ RD$ 10.00" / "− RD$ 10.00". */
  direction?: keyof typeof SIGNS;
}

export function MoneyText({
  amount,
  currency,
  direction,
  variant = 'amount',
  ...text
}: MoneyTextProps) {
  const formatted = formatMoney(amount, currency);
  return (
    <Typography variant={variant} {...text}>
      {direction ? `${SIGNS[direction]} ${formatted}` : formatted}
    </Typography>
  );
}
