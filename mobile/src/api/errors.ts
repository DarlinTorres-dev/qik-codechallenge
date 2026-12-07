import { CombinedGraphQLErrors } from '@apollo/client/errors';

export type ApiErrorKind =
  | 'INSUFFICIENT_FUNDS'
  | 'INVALID_AMOUNT'
  | 'ACCOUNT_NOT_ACTIVE'
  | 'BALANCE_LIMIT_EXCEEDED'
  | 'LEDGER_BUSY'
  | 'IDEMPOTENCY_CONFLICT'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'INVALID_DATE_RANGE'
  | 'VALIDATION'
  | 'UNAUTHENTICATED'
  | 'NETWORK'
  | 'UNKNOWN';

const KNOWN = new Set<string>([
  'INSUFFICIENT_FUNDS',
  'INVALID_AMOUNT',
  'ACCOUNT_NOT_ACTIVE',
  'BALANCE_LIMIT_EXCEEDED',
  'LEDGER_BUSY',
  'IDEMPOTENCY_CONFLICT',
  'NOT_FOUND',
  'RATE_LIMITED',
  'INVALID_DATE_RANGE',
  'UNAUTHENTICATED',
]);

/**
 * Reduces whatever Apollo threw to ONE of our own kinds. Anything the server sent that we do not
 * recognise becomes UNKNOWN: its text is never shown to the user.
 */
export function classifyError(error: unknown): ApiErrorKind {
  if (CombinedGraphQLErrors.is(error)) {
    const code = error.errors[0]?.extensions?.code;
    if (typeof code === 'string') {
      if (KNOWN.has(code)) {
        return code as ApiErrorKind;
      }
      if (
        code === 'BAD_USER_INPUT' ||
        code === 'BAD_REQUEST' ||
        code === 'GRAPHQL_VALIDATION_FAILED'
      ) {
        return 'VALIDATION';
      }
    }
    return 'UNKNOWN';
  }
  return error instanceof Error ? 'NETWORK' : 'UNKNOWN';
}

const MESSAGES: Record<ApiErrorKind, string> = {
  INSUFFICIENT_FUNDS: 'Fondos insuficientes: el monto es mayor que el saldo disponible.',
  INVALID_AMOUNT: 'El monto debe ser mayor que cero.',
  ACCOUNT_NOT_ACTIVE: 'La cuenta no está activa.',
  BALANCE_LIMIT_EXCEEDED: 'El saldo resultante supera el máximo permitido.',
  LEDGER_BUSY: 'La cuenta está ocupada con otra operación. Inténtalo de nuevo en un momento.',
  IDEMPOTENCY_CONFLICT: 'Esta operación ya se registró con datos distintos. Vuelve a empezar.',
  NOT_FOUND: 'No se encontró la cuenta.',
  RATE_LIMITED: 'Demasiadas operaciones seguidas. Espera un momento e inténtalo de nuevo.',
  INVALID_DATE_RANGE: 'La fecha inicial no puede ser posterior a la final.',
  VALIDATION: 'Revisa los datos ingresados.',
  UNAUTHENTICATED: 'Tu sesión expiró. Inicia sesión de nuevo.',
  NETWORK: 'No se pudo conectar con el servidor. Revisa tu conexión.',
  UNKNOWN: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
};

export function errorMessage(error: unknown): string {
  return MESSAGES[classifyError(error)];
}
