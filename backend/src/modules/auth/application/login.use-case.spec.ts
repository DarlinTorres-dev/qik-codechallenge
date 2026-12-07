import { InMemoryUserRepository } from '../../users/testing/in-memory-user.repository';
import { InvalidCredentialsError } from '../domain/auth.errors';
import { FakePasswordHasher, FakeTokenIssuer } from '../testing/fakes';
import { LoginUseCase } from './login.use-case';

describe('LoginUseCase', () => {
  let users: InMemoryUserRepository;
  let hasher: FakePasswordHasher;
  let useCase: LoginUseCase;

  beforeEach(async () => {
    users = new InMemoryUserRepository();
    hasher = new FakePasswordHasher();
    useCase = new LoginUseCase(users, hasher, new FakeTokenIssuer());
    await users.create({
      email: 'ana@example.com',
      fullName: 'Ana',
      passwordHash: 'hashed(correct-horse-battery)',
    });
  });

  it('returns a session for correct credentials, with a case-insensitive email', async () => {
    const session = await useCase.execute({
      email: 'ANA@example.com',
      password: 'correct-horse-battery',
    });

    expect(session.user.email).toBe('ana@example.com');
    expect(session.accessToken).toBe(`token-for-${session.user.id}`);
  });

  it('never returns the password hash', async () => {
    const session = await useCase.execute({
      email: 'ana@example.com',
      password: 'correct-horse-battery',
    });

    expect(Object.keys(session.user).sort()).toEqual(['createdAt', 'email', 'fullName', 'id']);
    expect(JSON.stringify(session)).not.toContain('hashed(');
  });

  it('fails with InvalidCredentialsError on a wrong password', async () => {
    await expect(
      useCase.execute({ email: 'ana@example.com', password: 'wrong' }),
    ).rejects.toBeInstanceOf(InvalidCredentialsError);
  });

  it('fails with the very same error on an unknown email (no user enumeration)', async () => {
    const unknown = await useCase
      .execute({ email: 'ghost@example.com', password: 'whatever' })
      .catch((error: unknown) => error);
    const wrong = await useCase
      .execute({ email: 'ana@example.com', password: 'wrong' })
      .catch((error: unknown) => error);

    expect(unknown).toBeInstanceOf(InvalidCredentialsError);
    expect(unknown).toEqual(wrong);
  });

  it('still runs a password comparison for an unknown email, to keep timing uniform', async () => {
    await useCase.execute({ email: 'ghost@example.com', password: 'whatever' }).catch(() => null);

    expect(hasher.verifyCalls).toEqual([{ plain: 'whatever', hash: null }]);
  });
});
