import type { GraphQLFormattedError } from 'graphql';
import { createGraphQlErrorFormatter } from './graphql-error-formatter';

const internal: GraphQLFormattedError = {
  message: 'invalid input syntax for type uuid: "abc" (constraint "UQ_users_email")',
  extensions: {
    code: 'INTERNAL_SERVER_ERROR',
    stacktrace: ['Error: boom', '    at secret/internal/path.ts:1:1'],
    originalError: { message: 'raw driver message', statusCode: 500 },
  },
};

const domain: GraphQLFormattedError = {
  message: 'User not found',
  extensions: { code: 'NOT_FOUND' },
};

describe('createGraphQlErrorFormatter', () => {
  describe('in production', () => {
    const format = createGraphQlErrorFormatter(true);

    it('replaces an unexpected error by a generic one, dropping every internal detail', () => {
      const result = format(internal);

      expect(result.message).toBe('Internal server error');
      expect(result.extensions).toEqual({ code: 'INTERNAL_SERVER_ERROR' });
      expect(JSON.stringify(result)).not.toMatch(/uuid|constraint|secret|driver|stack/i);
    });

    it('keeps the message and public code of a controlled domain error', () => {
      expect(format(domain)).toEqual(domain);
    });

    it('keeps UNAUTHENTICATED but strips the stack trace and original error', () => {
      const result = format({
        message: 'Unauthorized',
        extensions: {
          code: 'UNAUTHENTICATED',
          stacktrace: ['at somewhere'],
          originalError: { message: 'Unauthorized', statusCode: 401 },
        },
      });

      expect(result).toEqual({ message: 'Unauthorized', extensions: { code: 'UNAUTHENTICATED' } });
    });

    it('keeps validation errors readable', () => {
      const validation: GraphQLFormattedError = {
        message: 'Cannot query field "passwordHash" on type "User".',
        extensions: { code: 'GRAPHQL_VALIDATION_FAILED' },
      };

      expect(format(validation)).toEqual(validation);
    });

    it('copes with an error that has no extensions', () => {
      expect(format({ message: 'plain' })).toEqual({ message: 'plain', extensions: {} });
    });
  });

  it('returns the error untouched outside production, to ease debugging', () => {
    expect(createGraphQlErrorFormatter(false)(internal)).toBe(internal);
  });
});
