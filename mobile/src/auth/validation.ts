import { AuthApiError } from './auth-api';

/** Same limits as the backend, so the user hears about a problem before a round trip. */
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_EMAIL_LENGTH = 254;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72; // bcrypt only reads 72 BYTES
const MAX_NAME_LENGTH = 120;

export interface FieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
}

export function utf8ByteLength(text: string): number {
  let bytes = 0;
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

function checkEmail(email: string): string | undefined {
  const value = email.trim();
  if (!value) return 'Ingresa tu correo electrónico.';
  if (value.length > MAX_EMAIL_LENGTH || !EMAIL_PATTERN.test(value)) {
    return 'Ingresa un correo electrónico válido.';
  }
  return undefined;
}

export function validateLogin(email: string, password: string): FieldErrors {
  return {
    email: checkEmail(email),
    password: password ? undefined : 'Ingresa tu contraseña.',
  };
}

export function validateRegister(fullName: string, email: string, password: string): FieldErrors {
  const name = fullName.trim();
  let passwordError: string | undefined;
  if (password.length < MIN_PASSWORD_LENGTH) {
    passwordError = `La contraseña debe tener al menos ${MIN_PASSWORD_LENGTH} caracteres.`;
  } else if (utf8ByteLength(password) > MAX_PASSWORD_BYTES) {
    passwordError = 'La contraseña es demasiado larga.';
  }
  return {
    fullName: !name
      ? 'Ingresa tu nombre.'
      : name.length > MAX_NAME_LENGTH
        ? 'El nombre es demasiado largo.'
        : undefined,
    email: checkEmail(email),
    password: passwordError,
  };
}

export function hasErrors(errors: FieldErrors): boolean {
  return Object.values(errors).some((message) => message !== undefined);
}

/** A message for the user. Never echoes anything from the server: only our own text. */
export function authErrorMessage(error: unknown): string {
  if (!(error instanceof AuthApiError)) {
    return 'Ocurrió un error inesperado. Inténtalo de nuevo.';
  }
  switch (error.code) {
    case 'INVALID_CREDENTIALS':
      return 'Correo o contraseña incorrectos.';
    case 'EMAIL_ALREADY_REGISTERED':
      return 'Ya existe una cuenta con ese correo electrónico.';
    case 'RATE_LIMITED':
      return 'Demasiados intentos. Espera un momento e inténtalo de nuevo.';
    case 'VALIDATION':
      return 'Revisa los datos ingresados.';
    case 'NETWORK':
      return 'No se pudo conectar con el servidor. Revisa tu conexión.';
    case 'SERVER':
      return 'El servicio no está disponible en este momento. Inténtalo más tarde.';
  }
}
