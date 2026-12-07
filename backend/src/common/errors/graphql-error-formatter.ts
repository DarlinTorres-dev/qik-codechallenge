import type { GraphQLFormattedError } from 'graphql';

const INTERNAL_ERROR_CODE = 'INTERNAL_SERVER_ERROR';
const INTERNAL_ERROR_MESSAGE = 'Internal server error';

/** Extension keys that expose server internals; never sent to clients in production. */
const INTERNAL_EXTENSION_KEYS = new Set(['stacktrace', 'originalError']);

/**
 * Builds Apollo's `formatError` hook.
 *
 * In production, an unexpected failure (a SQL error, a bug...) reaches the client as a bare
 * `INTERNAL_SERVER_ERROR`, never with its original message: those can contain table or
 * constraint names and user-supplied values. The detail stays in the server log.
 *
 * Controlled errors keep their message and public code: domain errors (`NOT_FOUND`...),
 * `UNAUTHENTICATED`, validation errors (`BAD_REQUEST`, `GRAPHQL_VALIDATION_FAILED`).
 * Outside production the error is returned untouched to ease debugging.
 */
export function createGraphQlErrorFormatter(
  isProduction: boolean,
): (error: GraphQLFormattedError) => GraphQLFormattedError {
  return (error) => {
    if (!isProduction) {
      return error;
    }

    const extensions = Object.fromEntries(
      Object.entries(error.extensions ?? {}).filter(([key]) => !INTERNAL_EXTENSION_KEYS.has(key)),
    );

    if (extensions.code === INTERNAL_ERROR_CODE) {
      return {
        ...error,
        message: INTERNAL_ERROR_MESSAGE,
        extensions: { code: INTERNAL_ERROR_CODE },
      };
    }
    return { ...error, extensions };
  };
}
