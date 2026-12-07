import { Injectable } from '@nestjs/common';
import { normalizeEmail } from '../../users/domain/email';
import { UserRepository } from '../../users/domain/user.repository';
import { InvalidCredentialsError } from '../domain/auth.errors';
import { type AuthSession, PasswordHasher, TokenIssuer } from '../domain/ports';

export interface LoginCommand {
  email: string;
  password: string;
}

@Injectable()
export class LoginUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenIssuer,
  ) {}

  /** @throws InvalidCredentialsError for an unknown email AND for a wrong password (same error). */
  async execute(command: LoginCommand): Promise<AuthSession> {
    const found = await this.users.findByEmailWithCredentials(normalizeEmail(command.email));

    // Always run a password comparison, even for unknown emails, to keep timing uniform.
    const passwordMatches = await this.hasher.verify(command.password, found?.passwordHash ?? null);
    if (!found || !passwordMatches) {
      throw new InvalidCredentialsError();
    }

    // Explicit allow-list of public fields: a credential can never leak by being added later.
    const user = {
      id: found.id,
      email: found.email,
      fullName: found.fullName,
      createdAt: found.createdAt,
    };
    return { ...(await this.tokens.issue(user.id)), user };
  }
}
