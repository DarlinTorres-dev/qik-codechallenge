import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { TokenIssuer } from '../domain/ports';

@Injectable()
export class JwtTokenIssuer extends TokenIssuer {
  private readonly expiresIn: number;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService<EnvironmentVariables, true>,
  ) {
    super();
    this.expiresIn = config.get('JWT_EXPIRES_IN_SECONDS', { infer: true });
  }

  async issue(userId: string): Promise<{ accessToken: string; expiresIn: number }> {
    // Minimal claims: only `sub`. Algorithm and expiry come from JwtModule's signOptions.
    const accessToken = await this.jwt.signAsync({ sub: userId });
    return { accessToken, expiresIn: this.expiresIn };
  }
}
