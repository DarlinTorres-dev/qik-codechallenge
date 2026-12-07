import { Injectable } from '@nestjs/common';
import { normalizeEmail } from '../../users/domain/email';
import { UserRepository } from '../../users/domain/user.repository';
import { type AuthSession, PasswordHasher, TokenIssuer } from '../domain/ports';

export interface RegisterUserCommand {
  email: string;
  password: string;
  fullName: string;
}

@Injectable()
export class RegisterUserUseCase {
  constructor(
    private readonly users: UserRepository,
    private readonly hasher: PasswordHasher,
    private readonly tokens: TokenIssuer,
  ) {}

  /** @throws EmailAlreadyRegisteredError when the email is taken. */
  async execute(command: RegisterUserCommand): Promise<AuthSession> {
    const passwordHash = await this.hasher.hash(command.password);
    const user = await this.users.create({
      email: normalizeEmail(command.email),
      fullName: command.fullName.trim(),
      passwordHash,
    });
    return { ...(await this.tokens.issue(user.id)), user };
  }
}
