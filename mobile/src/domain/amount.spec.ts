import { parseAmountInput } from './amount';

describe('parseAmountInput', () => {
  it.each([
    ['100', '100'],
    ['100.5', '100.5'],
    ['100.50', '100.50'],
    ['0.01', '0.01'],
    ['  25.10  ', '25.10'],
    ['10,5', '10.5'],
    ['10,50', '10.50'],
    ['9999999999999.99', '9999999999999.99'],
  ])('accepts %s as %s, exactly as typed (no float round trip)', (text, amount) => {
    expect(parseAmountInput(text)).toEqual({ ok: true, amount });
  });

  it('keeps cents that a float could not represent', () => {
    expect(parseAmountInput('0.1')).toEqual({ ok: true, amount: '0.1' });
    expect(parseAmountInput('1234567890123.45')).toEqual({ ok: true, amount: '1234567890123.45' });
  });

  it('asks for an amount when empty', () => {
    expect(parseAmountInput('   ')).toEqual({ ok: false, message: 'Ingresa un monto.' });
  });

  it.each([
    'abc',
    '1.234',
    '1.',
    '.5',
    '-5',
    '+5',
    '1e3',
    '1,500.50',
    '1 000',
    '01',
    '00.50',
    '1..2',
  ])('rejects the malformed amount %s', (text) => {
    expect(parseAmountInput(text)).toEqual({
      ok: false,
      message: 'Ingresa un monto válido, con hasta 2 decimales.',
    });
  });

  it.each(['0', '0.0', '0.00', '0,00'])('rejects the zero amount %s', (text) => {
    expect(parseAmountInput(text)).toEqual({
      ok: false,
      message: 'El monto debe ser mayor que cero.',
    });
  });

  it('rejects absurdly large amounts', () => {
    expect(parseAmountInput('10000000000000')).toEqual({
      ok: false,
      message: 'El monto es demasiado grande.',
    });
  });
});
