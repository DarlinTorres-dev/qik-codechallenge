import type { ApolloServerPlugin } from '@apollo/server';
import { HttpException } from '@nestjs/common';
import type { GraphQLError } from 'graphql';
import type { PinoLogger } from 'nestjs-pino';
import type { AuthenticatedRequest } from '../common/auth/authenticated-request';

const INTERNAL = 'INTERNAL_SERVER_ERROR';

/**
 * The public code of an error as this plugin sees it, before the response is formatted. Errors
 * thrown by Nest guards and pipes are HTTP exceptions without a GraphQL code yet: a 4xx is a
 * rejected request (not a server failure), and must not be logged at error level.
 */
function classify(error: GraphQLError): string {
  if (typeof error.extensions?.code === 'string') {
    return error.extensions.code;
  }
  const original: unknown = error.originalError;
  if (original instanceof HttpException) {
    const status = original.getStatus();
    if (status === 401) return 'UNAUTHENTICATED';
    if (status === 403) return 'FORBIDDEN';
    if (status < 500) return 'BAD_REQUEST';
  }
  return INTERNAL;
}

/**
 * GraphQL reports failures inside an HTTP 200, so the request log alone would show every failed
 * operation as a success. This logs each failed operation with its public error code, operation
 * name and user: never the query text, the variables or any argument (they can hold secrets).
 *
 * The original message of an unexpected (internal) error IS logged here, server-side: it is
 * masked for the client by the error formatter, but operators need it to diagnose the failure.
 */
export function graphqlLoggingPlugin(logger: PinoLogger): ApolloServerPlugin {
  return {
    requestDidStart() {
      return Promise.resolve({
        didEncounterErrors(context) {
          const request = (context.contextValue as { req?: AuthenticatedRequest } | undefined)?.req;
          for (const error of context.errors ?? []) {
            const code = classify(error);
            const entry = {
              operation: context.operationName ?? 'anonymous',
              code,
              path: error.path?.join('.'),
              userId: request?.user?.id,
            };
            if (code === INTERNAL) {
              logger.error(
                { ...entry, message: error.message },
                'GraphQL operation failed unexpectedly',
              );
            } else {
              logger.warn(entry, 'GraphQL operation rejected');
            }
          }
          return Promise.resolve();
        },
      });
    },
  };
}
