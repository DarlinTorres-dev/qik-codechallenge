import { AuthApiError } from './auth-api';
import {
  authErrorMessage,
  hasErrors,
  utf8ByteLength,
  validateLogin,
  validateRegister,
} from './validation';

describe('validateLogin', () => {
  it('accepts a valid email and any non-empty password (no password rules revealed)', () => {
    expect(hasErrors(validateLogin('ana@example.com', 'x'))).toBe(false);
  });

  it('asks for both fields when empty', () => {
    const errors = validateLogin('  ', '');

    expect(errors.email).toBe('Ingresa tu correo electrónico.');
    expect(errors.password).toBe('Ingresa tu contraseña.');
  });

  it.each(['plain', 'a@b', '@example.com', 'a b@example.com', `${'a'.repeat(250)}@example.com`])(
    'rejects the email %s',
    (email) => {
      expect(validateLogin(email, 'x').email).toBe('Ingresa un correo electrónico válido.');
    },
  );
});

describe('validateRegister', () => {
  it('accepts valid data', () => {
    expect(hasErrors(validateRegister('Ana Pérez', 'ana@example.com', 'correct-horse'))).toBe(
      false,
    );
  });

  it('requires a non-blank name of at most 120 characters', () => {
    expect(validateRegister('   ', 'a@b.co', 'longenough').fullName).toBe('Ingresa tu nombre.');
    expect(validateRegister('x'.repeat(121), 'a@b.co', 'longenough').fullName).toBe(
      'El nombre es demasiado largo.',
    );
    expect(validateRegister('x'.repeat(120), 'a@b.co', 'longenough').fullName).toBeUndefined();
  });

  it('requires at least 8 characters', () => {
    expect(validateRegister('Ana', 'a@b.co', '1234567').password).toMatch(/al menos 8/);
    expect(validateRegister('Ana', 'a@b.co', '12345678').password).toBeUndefined();
  });

  it('limits the password in BYTES (bcrypt reads 72), not characters', () => {
    expect(validateRegister('Ana', 'a@b.co', 'a'.repeat(72)).password).toBeUndefined();
    expect(validateRegister('Ana', 'a@b.co', 'a'.repeat(73)).password).toBe(
      'La contraseña es demasiado larga.',
    );
    // 37 two-byte characters = 74 bytes, although only 37 characters long
    expect(validateRegister('Ana', 'a@b.co', 'é'.repeat(37)).password).toBe(
      'La contraseña es demasiado larga.',
    );
    expect(validateRegister('Ana', 'a@b.co', 'é'.repeat(36)).password).toBeUndefined();
  });
});

describe('utf8ByteLength', () => {
  it.each([
    ['abc', 3],
    ['é', 2],
    ['€', 3],
    ['😀', 4],
    ['', 0],
  ])('%s is %i bytes', (text, bytes) => {
    expect(utf8ByteLength(text)).toBe(bytes);
  });
});

describe('authErrorMessage', () => {
  it.each([
    'INVALID_CREDENTIALS',
    'EMAIL_ALREADY_REGISTERED',
    'RATE_LIMITED',
    'VALIDATION',
    'NETWORK',
    'SERVER',
  ] as const)('has its own Spanish text for %s', (code) => {
    const message = authErrorMessage(new AuthApiError(code));

    expect(message.length).toBeGreaterThan(10);
    expect(message).not.toContain(code);
  });

  it('uses a generic text for anything that is not an AuthApiError (never the raw error)', () => {
    expect(authErrorMessage(new Error('SQL error: relation "users"'))).toBe(
      'Ocurrió un error inesperado. Inténtalo de nuevo.',
    );
    expect(authErrorMessage('x')).toBe('Ocurrió un error inesperado. Inténtalo de nuevo.');
  });

  it('does not reveal whether it was the email or the password that was wrong', () => {
    expect(authErrorMessage(new AuthApiError('INVALID_CREDENTIALS'))).toBe(
      'Correo o contraseña incorrectos.',
    );
  });
});
