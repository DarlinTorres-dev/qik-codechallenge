import { EmailAlreadyRegisteredError } from '../../users/domain/user.errors';
import { InMemoryUserRepository } from '../../users/testing/in-memory-user.repository';
import { FakePasswordHasher, FakeTokenIssuer } from '../testing/fakes';
import { RegisterUserUseCase } from './register-user.use-case';

describe('RegisterUserUseCase', () => {
  let users: InMemoryUserRepository;
  let useCase: RegisterUserUseCase;

  beforeEach(() => {
    users = new InMemoryUserRepository();
    useCase = new RegisterUserUseCase(users, new FakePasswordHasher(), new FakeTokenIssuer());
  });

  const command = {
    email: 'Ana@Example.com',
    password: 'correct-horse-battery',
    fullName: ' Ana ',
  };

  it('stores a hash instead of the password and returns a session for the new user', async () => {
    const session = await useCase.execute(command);

    expect(users.stored).toHaveLength(1);
    expect(users.stored[0]?.passwordHash).toBe('hashed(correct-horse-battery)');
    expect(JSON.stringify(users.stored)).not.toContain('"password"');
    expect(session.accessToken).toBe(`token-for-${session.user.id}`);
    expect(session.expiresIn).toBe(3600);
  });

  it('normalizes the email and trims the full name', async () => {
    const { user } = await useCase.execute(command);

    expect(user.email).toBe('ana@example.com');
    expect(user.fullName).toBe('Ana');
  });

  it('returns a user without credential fields', async () => {
    const { user } = await useCase.execute(command);

    expect(Object.keys(user).sort()).toEqual(['createdAt', 'email', 'fullName', 'id']);
  });

  it('propagates EmailAlreadyRegisteredError for a taken email, ignoring the case', async () => {
    await useCase.execute(command);

    await expect(useCase.execute({ ...command, email: 'ANA@EXAMPLE.COM' })).rejects.toBeInstanceOf(
      EmailAlreadyRegisteredError,
    );
    expect(users.stored).toHaveLength(1);
  });
});
