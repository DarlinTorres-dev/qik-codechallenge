import { ArgumentsHost, Catch, ExceptionFilter } from '@nestjs/common';
import type { GqlContextType } from '@nestjs/graphql';
import type { Response } from 'express';
import { GraphQLError } from 'graphql';
import { DomainError } from './domain.error';

const HTTP_STATUS_BY_CODE: Readonly<Record<string, number>> = {
  EMAIL_ALREADY_REGISTERED: 409,
  INVALID_CREDENTIALS: 401,
  NOT_FOUND: 404,
};

/**
 * One filter, two transports: REST gets `{ statusCode, code, message }`, GraphQL gets an
 * error whose `extensions.code` carries the same stable machine-readable code.
 */
@Catch(DomainError)
export class DomainExceptionFilter implements ExceptionFilter<DomainError> {
  catch(exception: DomainError, host: ArgumentsHost): GraphQLError | void {
    if (host.getType<GqlContextType>() === 'graphql') {
      return new GraphQLError(exception.message, { extensions: { code: exception.code } });
    }

    const status = HTTP_STATUS_BY_CODE[exception.code] ?? 400;
    host.switchToHttp().getResponse<Response>().status(status).json({
      statusCode: status,
      code: exception.code,
      message: exception.message,
    });
  }
}
