import type { User } from '../../users/domain/user';

export interface AuthSession {
  accessToken: string;
  /** Lifetime of the access token, in seconds. */
  expiresIn: number;
  user: User;
}

export abstract class PasswordHasher {
  abstract hash(plain: string): Promise<string>;

  /**
   * Compares a plaintext password with a stored hash. When `hash` is null (user not found)
   * it must still spend the same time as a real comparison and return false, so response
   * timing does not reveal whether an email is registered.
   */
  abstract verify(plain: string, hash: string | null): Promise<boolean>;
}

export abstract class TokenIssuer {
  abstract issue(userId: string): Promise<{ accessToken: string; expiresIn: number }>;
}
