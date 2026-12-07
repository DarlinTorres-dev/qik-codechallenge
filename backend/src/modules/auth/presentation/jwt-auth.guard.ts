import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { isUUID } from 'class-validator';
import { type AuthenticatedRequest, getRequest } from '../../../common/auth/authenticated-request';
import { IS_PUBLIC_KEY } from '../../../common/auth/public.decorator';

/**
 * Registered globally (APP_GUARD): every REST route and GraphQL operation requires a valid
 * bearer token unless it is marked @Public(). Works for both transports through getRequest().
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (isPublic) {
      return true;
    }

    const request = getRequest(context);
    const token = extractBearerToken(request);
    if (!token) {
      throw new UnauthorizedException();
    }

    try {
      // Signature, expiry and algorithm (HS256 only, set in JwtModule verifyOptions) are all checked.
      const payload = await this.jwt.verifyAsync<{ sub?: unknown }>(token);
      // User ids are UUIDs: anything else can only come from a bug or a foreign issuer, and
      // would otherwise reach PostgreSQL as an invalid uuid and surface as an internal error.
      if (typeof payload.sub !== 'string' || !isUUID(payload.sub)) {
        throw new UnauthorizedException();
      }
      request.user = { id: payload.sub };
      return true;
    } catch {
      // Same response for malformed, forged and expired tokens: nothing to learn from it.
      throw new UnauthorizedException();
    }
  }
}

function extractBearerToken(request: AuthenticatedRequest): string | undefined {
  const [scheme, token] = request.headers.authorization?.split(' ') ?? [];
  return scheme?.toLowerCase() === 'bearer' && token ? token : undefined;
}
