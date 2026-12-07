import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcryptjs';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { PasswordHasher } from '../domain/ports';

@Injectable()
export class BcryptPasswordHasher extends PasswordHasher {
  private readonly cost: number;
  /** Valid hash of a random value, computed once, used to burn the same time for unknown users. */
  private dummyHash?: Promise<string>;

  constructor(config: ConfigService<EnvironmentVariables, true>) {
    super();
    this.cost = config.get('BCRYPT_COST', { infer: true });
  }

  hash(plain: string): Promise<string> {
    return bcrypt.hash(plain, this.cost);
  }

  async verify(plain: string, hash: string | null): Promise<boolean> {
    if (hash === null) {
      this.dummyHash ??= bcrypt.hash(`dummy-${Math.random()}`, this.cost);
      await bcrypt.compare(plain, await this.dummyHash);
      return false;
    }
    return bcrypt.compare(plain, hash);
  }
}
