import { DomainError } from '../../../common/errors/domain.error';

/**
 * Deliberately one error for "unknown email" and "wrong password": distinguishing them would
 * let an attacker enumerate which emails have an account.
 */
export class InvalidCredentialsError extends DomainError {
  readonly code = 'INVALID_CREDENTIALS';

  constructor() {
    super('Invalid email or password');
  }
}
