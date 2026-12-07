import { CombinedGraphQLErrors } from '@apollo/client/errors';
import { classifyError, errorMessage } from './errors';

const graphQlError = (code: string | undefined, message = 'server text') =>
  new CombinedGraphQLErrors({
    data: null,
    errors: [{ message, extensions: code ? { code } : undefined }],
  });

describe('classifyError', () => {
  it.each([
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
  ])('recognises the server code %s', (code) => {
    expect(classifyError(graphQlError(code))).toBe(code);
  });

  it.each(['BAD_USER_INPUT', 'BAD_REQUEST', 'GRAPHQL_VALIDATION_FAILED'])(
    'groups %s as a validation problem',
    (code) => {
      expect(classifyError(graphQlError(code))).toBe('VALIDATION');
    },
  );

  it('does not trust unknown server codes', () => {
    expect(classifyError(graphQlError('SOMETHING_NEW'))).toBe('UNKNOWN');
    expect(classifyError(graphQlError(undefined))).toBe('UNKNOWN');
  });

  it('treats any other Error as a connection problem and anything else as unknown', () => {
    expect(classifyError(new TypeError('Network request failed'))).toBe('NETWORK');
    expect(classifyError('boom')).toBe('UNKNOWN');
    expect(classifyError(undefined)).toBe('UNKNOWN');
  });
});

describe('errorMessage', () => {
  it('explains insufficient funds in plain language', () => {
    expect(errorMessage(graphQlError('INSUFFICIENT_FUNDS'))).toMatch(/Fondos insuficientes/);
  });

  it('never shows the text the server sent', () => {
    expect(errorMessage(graphQlError('SOMETHING_NEW', 'SQL: relation "x" missing'))).not.toMatch(
      /SQL|relation/,
    );
    expect(errorMessage(graphQlError('NOT_FOUND', 'Account 123 not found'))).not.toMatch(/123/);
  });

  it('has a distinct message for each kind', () => {
    const codes = [
      'INSUFFICIENT_FUNDS',
      'LEDGER_BUSY',
      'RATE_LIMITED',
      'NOT_FOUND',
      'UNAUTHENTICATED',
    ];
    const messages = new Set(codes.map((code) => errorMessage(graphQlError(code))));

    expect(messages.size).toBe(codes.length);
  });
});
