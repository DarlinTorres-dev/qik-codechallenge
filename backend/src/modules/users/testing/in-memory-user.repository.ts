import { randomUUID } from 'node:crypto';
import type { NewUser, User, UserWithCredentials } from '../domain/user';
import { EmailAlreadyRegisteredError } from '../domain/user.errors';
import { UserRepository } from '../domain/user.repository';

/** Test double for the UserRepository port: same contract, no database. */
export class InMemoryUserRepository extends UserRepository {
  readonly stored: UserWithCredentials[] = [];

  create(newUser: NewUser): Promise<User> {
    if (this.stored.some((user) => user.email === newUser.email)) {
      return Promise.reject(new EmailAlreadyRegisteredError());
    }
    const created: UserWithCredentials = { id: randomUUID(), createdAt: new Date(), ...newUser };
    this.stored.push(created);
    return Promise.resolve(toUser(created));
  }

  findById(id: string): Promise<User | null> {
    const found = this.stored.find((user) => user.id === id);
    return Promise.resolve(found ? toUser(found) : null);
  }

  findByEmailWithCredentials(email: string): Promise<UserWithCredentials | null> {
    return Promise.resolve(this.stored.find((user) => user.email === email) ?? null);
  }
}

function toUser({ id, email, fullName, createdAt }: UserWithCredentials): User {
  return { id, email, fullName, createdAt };
}
