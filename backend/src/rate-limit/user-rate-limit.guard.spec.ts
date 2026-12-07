import type { ExecutionContext } from '@nestjs/common';
import type { RateLimitDecision, RateLimiter } from './rate-limiter';
import { RateLimitedError } from './rate-limited.error';
import { UserRateLimitGuard } from './user-rate-limit.guard';

class SomeResolver {}

/** A named function: the guard derives the counter's scope from the handler's name. */
function someMutation(): void {
  return undefined;
}

interface FakeRequest {
  user?: { id: string };
  ip?: string;
  res?: { setHeader: jest.Mock };
}

function httpContext(request: FakeRequest): ExecutionContext {
  return {
    getType: () => 'http',
    getClass: () => SomeResolver,
    getHandler: () => someMutation,
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
}

function graphqlContext(request: FakeRequest): ExecutionContext {
  return {
    getType: () => 'graphql',
    getClass: () => SomeResolver,
    getHandler: () => someMutation,
    getArgs: () => [undefined, {}, { req: request }, {}],
  } as unknown as ExecutionContext;
}

describe('UserRateLimitGuard', () => {
  const allowed: RateLimitDecision = {
    allowed: true,
    limit: 5,
    remaining: 4,
    retryAfterSeconds: 60,
  };
  const blocked: RateLimitDecision = {
    allowed: false,
    limit: 5,
    remaining: 0,
    retryAfterSeconds: 42,
  };
  let hit: jest.Mock;
  let guard: UserRateLimitGuard;
  let response: { setHeader: jest.Mock };

  beforeEach(() => {
    hit = jest.fn().mockResolvedValue(allowed);
    guard = new UserRateLimitGuard({ hit } as unknown as RateLimiter);
    response = { setHeader: jest.fn() };
  });

  it('counts by the AUTHENTICATED user id and by handler', async () => {
    await guard.canActivate(httpContext({ user: { id: 'user-1' }, ip: '10.0.0.1', res: response }));

    expect(hit).toHaveBeenCalledWith('SomeResolver.someMutation', 'user-1');
  });

  it('works for GraphQL, reading the request from the GraphQL context', async () => {
    await expect(
      guard.canActivate(graphqlContext({ user: { id: 'user-2' }, res: response })),
    ).resolves.toBe(true);

    expect(hit).toHaveBeenCalledWith('SomeResolver.someMutation', 'user-2');
  });

  it('uses the client IP only when there is no authenticated user', async () => {
    await guard.canActivate(httpContext({ ip: '10.0.0.9', res: response }));

    expect(hit).toHaveBeenCalledWith('SomeResolver.someMutation', 'ip:10.0.0.9');
  });

  it('a user id sent by the client can never choose the counter: only request.user counts', async () => {
    const request = { user: { id: 'real-user' }, body: { userId: 'victim' }, res: response };

    await guard.canActivate(httpContext(request));

    expect(hit).toHaveBeenCalledWith(expect.any(String), 'real-user');
  });

  it('lets the request through and reports the budget in headers', async () => {
    await expect(
      guard.canActivate(httpContext({ user: { id: 'u' }, res: response })),
    ).resolves.toBe(true);

    expect(response.setHeader).toHaveBeenCalledWith('X-RateLimit-Limit', 5);
    expect(response.setHeader).toHaveBeenCalledWith('X-RateLimit-Remaining', 4);
  });

  it('rejects with RATE_LIMITED and Retry-After once the limit is exceeded', async () => {
    hit.mockResolvedValue(blocked);

    const failure = await guard
      .canActivate(httpContext({ user: { id: 'u' }, res: response }))
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(RateLimitedError);
    expect((failure as RateLimitedError).code).toBe('RATE_LIMITED');
    expect((failure as RateLimitedError).retryAfterSeconds).toBe(42);
    expect(response.setHeader).toHaveBeenCalledWith('Retry-After', 42);
  });

  it('copes with a request that has no response object (GraphQL context carries only the request)', async () => {
    await expect(guard.canActivate(graphqlContext({ user: { id: 'u' } }))).resolves.toBe(true);
  });
});
