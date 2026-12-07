import { Injectable } from '@nestjs/common';
import type { User } from '../domain/user';
import { UserNotFoundError } from '../domain/user.errors';
import { UserRepository } from '../domain/user.repository';

@Injectable()
export class GetCurrentUserUseCase {
  constructor(private readonly users: UserRepository) {}

  async execute(userId: string): Promise<User> {
    const user = await this.users.findById(userId);
    if (!user) {
      throw new UserNotFoundError();
    }
    return user;
  }
}
