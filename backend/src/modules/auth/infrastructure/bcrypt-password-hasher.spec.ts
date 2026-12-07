import type { ConfigService } from '@nestjs/config';
import type { EnvironmentVariables } from '../../../config/env.validation';
import { BcryptPasswordHasher } from './bcrypt-password-hasher';

function buildHasher(cost: number): BcryptPasswordHasher {
  const config = { get: () => cost } as unknown as ConfigService<EnvironmentVariables, true>;
  return new BcryptPasswordHasher(config);
}

describe('BcryptPasswordHasher', () => {
  const hasher = buildHasher(4);

  it('produces a bcrypt hash that differs from the password and from other hashes of it', async () => {
    const first = await hasher.hash('correct-horse-battery');
    const second = await hasher.hash('correct-horse-battery');

    expect(first).toMatch(/^\$2[aby]\$04\$/);
    expect(first).not.toContain('correct-horse-battery');
    expect(first).not.toBe(second); // random salt
  });

  it('uses the configured cost factor', async () => {
    expect(await buildHasher(5).hash('x-password-123')).toMatch(/^\$2[aby]\$05\$/);
  });

  it('verifies the right password and rejects a wrong one', async () => {
    const hash = await hasher.hash('correct-horse-battery');

    await expect(hasher.verify('correct-horse-battery', hash)).resolves.toBe(true);
    await expect(hasher.verify('wrong-password', hash)).resolves.toBe(false);
  });

  it('returns false for a missing hash (unknown user) after doing real work', async () => {
    await expect(hasher.verify('anything-at-all', null)).resolves.toBe(false);
  });
});
