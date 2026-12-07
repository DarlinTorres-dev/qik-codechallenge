import { CanActivate, ExecutionContext, Injectable, UseGuards } from '@nestjs/common';
import { getRequest } from '../common/auth/authenticated-request';
import { RateLimiter } from './rate-limiter';
import { RateLimitedError } from './rate-limited.error';

/**
 * Per-USER rate limit for GraphQL mutations (and REST handlers). The counter is keyed by the
 * authenticated user id and by handler, so one user's burst never consumes another's budget and
 * `createAccount` and `recordTransaction` are counted separately.
 *
 * It runs AFTER the global JWT guard, so the identity is the verified token's: an unauthenticated
 * request is rejected before it can touch (or spoof) anyone's counter. Without a user (a @Public
 * handler) it falls back to the client IP.
 */
@Injectable()
export class UserRateLimitGuard implements CanActivate {
  constructor(private readonly limiter: RateLimiter) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = getRequest(context);
    const identity = request.user?.id ?? `ip:${request.ip ?? 'unknown'}`;
    const scope = `${context.getClass().name}.${context.getHandler().name}`;

    const decision = await this.limiter.hit(scope, identity);

    const response = request.res; // Express response (the GraphQL context only carries the request)
    response?.setHeader('X-RateLimit-Limit', decision.limit);
    response?.setHeader('X-RateLimit-Remaining', decision.remaining);
    if (!decision.allowed) {
      response?.setHeader('Retry-After', decision.retryAfterSeconds);
      throw new RateLimitedError(decision.retryAfterSeconds);
    }
    return true;
  }
}

/** Applies the per-user limit to a resolver method or controller handler. */
export const UserRateLimit = (): MethodDecorator & ClassDecorator => UseGuards(UserRateLimitGuard);
