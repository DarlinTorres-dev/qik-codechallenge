import {
  CombinedGraphQLErrors,
  CombinedProtocolErrors,
  ServerError,
  ServerParseError,
} from '@apollo/client/errors';
import { RequestTimeoutError } from '../connectivity/links';
import {
  classifyError,
  createAccountErrorMessage,
  errorMessage,
  transactionErrorMessage,
} from './errors';

function httpResponse(status: number): Response {
  return { status, ok: status < 300, headers: new Headers() } as unknown as Response;
}

const serverError = (status: number, bodyText = '') =>
  new ServerError(`Response not successful: Received status code ${status}`, {
    response: httpResponse(status),
    bodyText,
  });

const withCode = (code: string) => JSON.stringify({ errors: [{ extensions: { code } }] });

describe('classifyError: an HTTP answer is never a network failure', () => {
  it.each([500, 502, 503, 504])('HTTP %i is SERVER', (status) => {
    expect(classifyError(serverError(status, '<html>Bad gateway</html>'))).toBe('SERVER');
  });

  it('a 2xx that is not a GraphQL answer (malformed) is SERVER', () => {
    expect(classifyError(serverError(200, '{"hello":"world"}'))).toBe('SERVER');
  });

  it('a body that cannot be read (a proxy sending HTML) is SERVER', () => {
    const parse = new ServerParseError(new SyntaxError('Unexpected token <'), {
      response: httpResponse(200),
      bodyText: '<html>Sign in to the wifi</html>',
    });
    expect(classifyError(parse)).toBe('SERVER');
  });

  it('HTTP 429 is the rate limit, whatever the body says', () => {
    expect(classifyError(serverError(429, 'Too Many Requests'))).toBe('RATE_LIMITED');
  });

  it("a 4xx keeps the API's own code when the body carries one", () => {
    expect(classifyError(serverError(400, withCode('GRAPHQL_VALIDATION_FAILED')))).toBe(
      'VALIDATION',
    );
    expect(classifyError(serverError(401, withCode('UNAUTHENTICATED')))).toBe('UNAUTHENTICATED');
    expect(classifyError(serverError(404, withCode('NOT_FOUND')))).toBe('NOT_FOUND');
  });

  it.each([
    ['plain text', 'Not Found'],
    ['JSON without errors', '{"a":1}'],
    ['JSON null', 'null'],
    ['an empty errors list', '{"errors":[]}'],
    ['a code that is not a string', '{"errors":[{"extensions":{"code":42}}]}'],
    ['an unknown code', withCode('SOMETHING_NEW')],
  ])('a 4xx whose body is %s is UNKNOWN, not NETWORK', (_name, body) => {
    expect(classifyError(serverError(404, body))).toBe('UNKNOWN');
  });

  it('protocol errors are UNKNOWN (the server answered)', () => {
    expect(classifyError(new CombinedProtocolErrors([{ message: 'x' }]))).toBe('UNKNOWN');
  });
});

describe('classifyError: what stays NETWORK', () => {
  it('a failed fetch (no connection, unreachable host)', () => {
    expect(classifyError(new TypeError('Network request failed'))).toBe('NETWORK');
  });

  it('a request that timed out', () => {
    expect(classifyError(new RequestTimeoutError(15_000))).toBe('NETWORK');
  });
});

describe('classifyError: GraphQL errors keep their own treatment', () => {
  const graphQl = (code: string) =>
    new CombinedGraphQLErrors({ data: null, errors: [{ message: 'x', extensions: { code } }] });

  it('keeps the specific code, authentication included', () => {
    expect(classifyError(graphQl('UNAUTHENTICATED'))).toBe('UNAUTHENTICATED');
    expect(classifyError(graphQl('INSUFFICIENT_FUNDS'))).toBe('INSUFFICIENT_FUNDS');
    expect(classifyError(graphQl('BAD_USER_INPUT'))).toBe('VALIDATION');
    expect(classifyError(graphQl('SOMETHING_NEW'))).toBe('UNKNOWN');
  });
});

describe('messages', () => {
  it('SERVER has its own message, which does not blame the connection', () => {
    const message = errorMessage(serverError(503));
    expect(message).toMatch(/servidor no respondió correctamente/);
    expect(message).not.toMatch(/conexión/);
  });

  it('never shows what the server sent', () => {
    expect(errorMessage(serverError(500, 'SQL: relation "x" does not exist'))).not.toMatch(
      /relation/,
    );
  });
});

describe('transactionErrorMessage: after a failure to communicate, the outcome is unknown', () => {
  const unknownOutcomes = [
    ['NETWORK', new TypeError('Network request failed')],
    ['timeout', new RequestTimeoutError(15_000)],
    ['SERVER', serverError(502)],
  ] as const;

  it.each(unknownOutcomes)('%s: says it could not be confirmed and to check first', (_n, error) => {
    const message = transactionErrorMessage(error);
    expect(message).toMatch(/no se pudo confirmar si la operación se registró/);
    expect(message).toMatch(/Revisa los movimientos de la cuenta antes de operar de nuevo/);
  });

  it.each(unknownOutcomes)(
    '%s: promises no duplicate ONLY for the same data on the same screen',
    (_n, error) => {
      const message = transactionErrorMessage(error);
      expect(message).toMatch(
        /Si reintentas con los mismos datos sin salir de esta pantalla, no se aplicará dos veces/,
      );
      expect(message).not.toMatch(/^Puedes reintentar/); // never an unconditional promise
    },
  );

  it('keeps the NETWORK wording the app already used for its first words', () => {
    expect(transactionErrorMessage(new TypeError('x'))).toMatch(/^No se pudo conectar/);
  });

  it('answers that the server DID give are shown as before', () => {
    const rejected = new CombinedGraphQLErrors({
      data: null,
      errors: [{ message: 'x', extensions: { code: 'INSUFFICIENT_FUNDS' } }],
    });
    expect(transactionErrorMessage(rejected)).toBe(errorMessage(rejected));
    expect(transactionErrorMessage(serverError(429))).toBe(errorMessage(serverError(429)));
  });
});

describe('createAccountErrorMessage: creating has no idempotency key', () => {
  it('asks to check the list instead of promising a safe retry', () => {
    const message = createAccountErrorMessage(new RequestTimeoutError(15_000));
    expect(message).toMatch(/^No se pudo conectar/);
    expect(message).toMatch(/no se pudo confirmar si la cuenta se creó/);
    expect(message).toMatch(/Revisa tu lista de cuentas antes de intentarlo de nuevo/);
    expect(message).not.toMatch(/no se aplicará dos veces/);
  });

  it('keeps every other message as it was', () => {
    const rejected = new CombinedGraphQLErrors({
      data: null,
      errors: [{ message: 'x', extensions: { code: 'RATE_LIMITED' } }],
    });
    expect(createAccountErrorMessage(rejected)).toBe(errorMessage(rejected));
  });
});
