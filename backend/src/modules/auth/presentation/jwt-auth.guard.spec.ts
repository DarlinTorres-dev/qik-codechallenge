import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import type { AuthenticatedRequest } from '../../../common/auth/authenticated-request';
import { IS_PUBLIC_KEY } from '../../../common/auth/public.decorator';
import { JwtAuthGuard } from './jwt-auth.guard';

const SECRET = 'unit-test-secret-0123456789-0123456789';
const USER_ID = '8f14e45f-ceea-467a-9a1b-3c5d7e9a1b2c';

function buildContext(headers: Record<string, string> = {}): {
  context: ExecutionContext;
  request: AuthenticatedRequest;
} {
  const request = { headers } as AuthenticatedRequest;
  const context = {
    getType: () => 'http',
    getHandler: () => () => undefined,
    getClass: () => class {},
    switchToHttp: () => ({ getRequest: () => request }),
  } as unknown as ExecutionContext;
  return { context, request };
}

describe('JwtAuthGuard', () => {
  const jwt = new JwtService({
    secret: SECRET,
    signOptions: { algorithm: 'HS256', expiresIn: 60 },
    verifyOptions: { algorithms: ['HS256'] },
  });
  const reflector = new Reflector();
  const guard = new JwtAuthGuard(reflector, jwt);

  it('lets @Public() routes through without a token', async () => {
    const lookup = jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(true);
    const { context } = buildContext();

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(lookup).toHaveBeenCalledWith(IS_PUBLIC_KEY, expect.any(Array));
  });

  it('attaches the user id from a valid token to the request', async () => {
    const token = await jwt.signAsync({ sub: USER_ID });
    const { context, request } = buildContext({ authorization: `Bearer ${token}` });

    await expect(guard.canActivate(context)).resolves.toBe(true);
    expect(request.user).toEqual({ id: USER_ID });
  });

  it.each([
    ['no Authorization header', {}],
    ['a non-Bearer scheme', { authorization: 'Basic abc' }],
    ['an empty Bearer token', { authorization: 'Bearer ' }],
    ['a malformed token', { authorization: 'Bearer abc.def.ghi' }],
  ])('rejects %s', async (_label, headers) => {
    const { context, request } = buildContext(headers);

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(request.user).toBeUndefined();
  });

  it('rejects a token signed with a different secret', async () => {
    const foreign = await new JwtService({
      secret: 'another-secret-0123456789-0123456789',
    }).signAsync({ sub: USER_ID });
    const { context } = buildContext({ authorization: `Bearer ${foreign}` });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects a token signed with another algorithm even when the secret is right', async () => {
    const hs512 = await new JwtService({
      secret: SECRET,
      signOptions: { algorithm: 'HS512' },
    }).signAsync({ sub: USER_ID });
    const { context } = buildContext({ authorization: `Bearer ${hs512}` });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('rejects an expired token', async () => {
    const expired = await jwt.signAsync({ sub: USER_ID }, { expiresIn: -10 });
    const { context } = buildContext({ authorization: `Bearer ${expired}` });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it.each([
    ['a non-UUID string', 'user-1'],
    ['an empty string', ''],
    [
      'a UUID-looking value with an injected suffix',
      '8f14e45f-ceea-467a-9a1b-3c5d7e9a1b2c; DROP TABLE users',
    ],
  ])('rejects a validly signed token whose sub is %s', async (_label, sub) => {
    const token = await jwt.signAsync({ sub });
    const { context, request } = buildContext({ authorization: `Bearer ${token}` });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(request.user).toBeUndefined();
  });
  it('rejects a valid token that has no sub claim', async () => {
    const noSubject = await jwt.signAsync({});
    const { context } = buildContext({ authorization: `Bearer ${noSubject}` });

    await expect(guard.canActivate(context)).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
