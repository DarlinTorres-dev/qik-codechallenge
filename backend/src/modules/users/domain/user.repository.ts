import type { NewUser, User, UserWithCredentials } from './user';

/**
 * Port implemented by the infrastructure layer. An abstract class (not an interface) so it
 * doubles as the Nest injection token without extra boilerplate.
 */
export abstract class UserRepository {
  /** @throws EmailAlreadyRegisteredError when the email is taken (enforced by a DB constraint). */
  abstract create(user: NewUser): Promise<User>;

  abstract findById(id: string): Promise<User | null>;

  /** Includes the password hash. Use only to verify a login. */
  abstract findByEmailWithCredentials(email: string): Promise<UserWithCredentials | null>;
}
