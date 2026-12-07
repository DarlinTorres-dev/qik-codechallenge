import { formatMoney } from './money';

describe('formatMoney (exact, string-based)', () => {
  it.each([
    ['0', 'DOP', 'RD$ 0.00'],
    ['0.5', 'DOP', 'RD$ 0.50'],
    ['10', 'USD', 'US$ 10.00'],
    ['1500.5', 'DOP', 'RD$ 1,500.50'],
    ['999.99', 'DOP', 'RD$ 999.99'],
    ['1000', 'USD', 'US$ 1,000.00'],
    ['1234567.89', 'DOP', 'RD$ 1,234,567.89'],
  ] as const)('%s %s -> %s', (amount, currency, expected) => {
    expect(formatMoney(amount, currency)).toBe(expected);
  });

  it('never loses a cent on amounts beyond what a float holds exactly', () => {
    expect(formatMoney('90071992547409.93', 'DOP')).toBe('RD$ 90,071,992,547,409.93');
    expect(formatMoney('92233720368547758.07', 'DOP')).toBe('RD$ 92,233,720,368,547,758.07');
  });

  it('shows anything that is not a plain decimal as received, never a made-up number', () => {
    expect(formatMoney('abc', 'DOP')).toBe('RD$ abc');
    expect(formatMoney('', 'USD')).toBe('US$ ');
  });
});
