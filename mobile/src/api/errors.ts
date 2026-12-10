import {
  CombinedGraphQLErrors,
  CombinedProtocolErrors,
  ServerError,
  ServerParseError,
} from '@apollo/client/errors';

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
  | 'SERVER'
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

/** What one of the API's own error codes means to the app. Anything unrecognised is UNKNOWN. */
function kindOfCode(code: unknown): ApiErrorKind {
  if (typeof code !== 'string') {
    return 'UNKNOWN';
  }
  if (KNOWN.has(code)) {
    return code as ApiErrorKind;
  }
  if (code === 'BAD_USER_INPUT' || code === 'BAD_REQUEST' || code === 'GRAPHQL_VALIDATION_FAILED') {
    return 'VALIDATION';
  }
  return 'UNKNOWN';
}

/** The first GraphQL error code of a JSON body, if the body has one (it may be anything at all). */
function codeInBody(bodyText: string): unknown {
  try {
    const body: unknown = JSON.parse(bodyText);
    const errors = (body as { errors?: { extensions?: { code?: unknown } }[] } | null)?.errors;
    return Array.isArray(errors) ? errors[0]?.extensions?.code : undefined;
  } catch {
    return undefined;
  }
}

/**
 * A reply that arrived, but not as a normal GraphQL answer. Only the status decides what it is:
 *  - 5xx, or a 2xx/3xx that is not a GraphQL answer: the server (or something in front of it)
 *    failed or sent rubbish -> SERVER;
 *  - 429: the rate limit;
 *  - any other 4xx: the API's own code in the body, if it sent one, otherwise UNKNOWN.
 * It is never NETWORK: the server was reached.
 */
function kindOfHttpFailure(error: ServerError): ApiErrorKind {
  const status = error.statusCode;
  if (status >= 500 || status < 400) {
    return 'SERVER';
  }
  if (status === 429) {
    return 'RATE_LIMITED';
  }
  return kindOfCode(codeInBody(error.bodyText));
}

/**
 * Reduces whatever Apollo threw to ONE of our own kinds. Anything the server sent that we do not
 * recognise becomes UNKNOWN: its text is never shown to the user.
 *
 *  - GraphQL errors keep their own, specific code (including UNAUTHENTICATED);
 *  - NETWORK is only for failing to communicate at all: no connection, an unreachable host, a
 *    timeout. An HTTP answer, of any status, is never a network failure.
 */
export function classifyError(error: unknown): ApiErrorKind {
  if (CombinedGraphQLErrors.is(error)) {
    return kindOfCode(error.errors[0]?.extensions?.code);
  }
  if (ServerError.is(error)) {
    return kindOfHttpFailure(error);
  }
  if (ServerParseError.is(error)) {
    return 'SERVER';
  }
  if (CombinedProtocolErrors.is(error)) {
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
  SERVER: 'El servidor no respondió correctamente. Inténtalo de nuevo en un momento.',
  UNKNOWN: 'Ocurrió un error inesperado. Inténtalo de nuevo.',
};

export function errorMessage(error: unknown): string {
  return MESSAGES[classifyError(error)];
}

/**
 * After NETWORK or SERVER the outcome of a write is UNKNOWN: the request may have been lost on the
 * way in, or applied and lost on the way back. These messages say so instead of promising either.
 */
const UNCONFIRMED: Partial<Record<ApiErrorKind, string>> = {
  NETWORK: 'No se pudo conectar con el servidor, así que no se pudo confirmar',
  SERVER: 'El servidor no respondió correctamente, así que no se pudo confirmar',
};

/**
 * For a recorded credit or debit. The idempotency key makes retrying SAFE (the server applies a key
 * at most once, and the app keeps the key while the operation is unchanged and the screen stays
 * open), so the message may say that; but it cannot promise it once the operation changes or the
 * screen is left, so it sends the user to check the movements first.
 */
export function transactionErrorMessage(error: unknown): string {
  const unconfirmed = UNCONFIRMED[classifyError(error)];
  return unconfirmed
    ? `${unconfirmed} si la operación se registró. Revisa los movimientos de la cuenta antes de operar de nuevo. Si reintentas con los mismos datos sin salir de esta pantalla, no se aplicará dos veces.`
    : errorMessage(error);
}

/** For a created account: creating has no idempotency key, so a retry could create a second one. */
export function createAccountErrorMessage(error: unknown): string {
  const unconfirmed = UNCONFIRMED[classifyError(error)];
  return unconfirmed
    ? `${unconfirmed} si la cuenta se creó. Revisa tu lista de cuentas antes de intentarlo de nuevo.`
    : errorMessage(error);
}
