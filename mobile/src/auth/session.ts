import type { UserProfile } from '../domain/types';

export interface Session {
  accessToken: string;
  user: UserProfile;
  /** Epoch milliseconds at which the token stops being valid. */
  expiresAt: number;
}

/** Treat a token as expired slightly early, so it is never sent right as it dies. */
const EXPIRY_SKEW_MS = 30_000;

export function isExpired(session: Session, now: number): boolean {
  return now + EXPIRY_SKEW_MS >= session.expiresAt;
}

export function isUserProfile(value: unknown): value is UserProfile {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { id, email, fullName } = value as Record<string, unknown>;
  return typeof id === 'string' && typeof email === 'string' && typeof fullName === 'string';
}

export function isSession(value: unknown): value is Session {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const { accessToken, user, expiresAt } = value as Record<string, unknown>;
  return (
    typeof accessToken === 'string' &&
    accessToken.length > 0 &&
    isUserProfile(user) &&
    typeof expiresAt === 'number' &&
    Number.isFinite(expiresAt)
  );
}
