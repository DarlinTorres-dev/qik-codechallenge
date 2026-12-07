import { createParamDecorator, ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { type AuthenticatedUser, getRequest } from './authenticated-request';

/**
 * Injects the authenticated user (from the verified token) into a handler or resolver.
 * Use `@CurrentUser().id` as the owner filter; never accept a user id as client input.
 */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser => {
    const { user } = getRequest(context);
    if (!user) {
      // Only reachable if a handler is marked @Public() but still asks for the user.
      throw new UnauthorizedException();
    }
    return user;
  },
);
