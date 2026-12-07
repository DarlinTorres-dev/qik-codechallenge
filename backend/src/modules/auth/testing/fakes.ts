import { PasswordHasher, TokenIssuer } from '../domain/ports';

/** Reversible on purpose, so tests can assert what was hashed without real bcrypt cost. */
export class FakePasswordHasher extends PasswordHasher {
  readonly verifyCalls: { plain: string; hash: string | null }[] = [];

  hash(plain: string): Promise<string> {
    return Promise.resolve(`hashed(${plain})`);
  }

  verify(plain: string, hash: string | null): Promise<boolean> {
    this.verifyCalls.push({ plain, hash });
    return Promise.resolve(hash !== null && hash === `hashed(${plain})`);
  }
}

export class FakeTokenIssuer extends TokenIssuer {
  issue(userId: string): Promise<{ accessToken: string; expiresIn: number }> {
    return Promise.resolve({ accessToken: `token-for-${userId}`, expiresIn: 3600 });
  }
}
