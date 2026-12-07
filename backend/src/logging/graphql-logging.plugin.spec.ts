import {
  ForbiddenException,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';
import { GraphQLError } from 'graphql';
import type { PinoLogger } from 'nestjs-pino';
import { graphqlLoggingPlugin } from './graphql-logging.plugin';

async function logFailure(error: GraphQLError) {
  const logger = { warn: jest.fn(), error: jest.fn() };
  const listener = await graphqlLoggingPlugin(logger as unknown as PinoLogger).requestDidStart?.(
    {} as never,
  );
  await (listener as { didEncounterErrors: (c: unknown) => Promise<void> }).didEncounterErrors({
    errors: [error],
    operationName: 'Op',
    contextValue: { req: { user: { id: 'user-1' } } },
  });
  return logger;
}

describe('graphqlLoggingPlugin', () => {
  it('logs a controlled error as a warning with its public code, never its arguments', async () => {
    const logger = await logFailure(
      new GraphQLError('Account not found', {
        extensions: { code: 'NOT_FOUND' },
        path: ['account'],
      }),
    );

    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(
      { operation: 'Op', code: 'NOT_FOUND', path: 'account', userId: 'user-1' },
      'GraphQL operation rejected',
    );
  });

  it.each([
    [new UnauthorizedException(), 'UNAUTHENTICATED'],
    [new ForbiddenException(), 'FORBIDDEN'],
  ])('treats a guard rejection (%s) as a warning, not a server failure', async (original, code) => {
    const logger = await logFailure(new GraphQLError('x', { originalError: original }));

    expect(logger.error).not.toHaveBeenCalled();
    expect(logger.warn).toHaveBeenCalledWith(expect.objectContaining({ code }), expect.any(String));
  });

  it('logs an unexpected failure at error level, with the original message for operators', async () => {
    const logger = await logFailure(
      new GraphQLError('boom', { originalError: new InternalServerErrorException('boom') }),
    );

    expect(logger.warn).not.toHaveBeenCalled();
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'INTERNAL_SERVER_ERROR', message: 'boom' }),
      'GraphQL operation failed unexpectedly',
    );
  });
});
