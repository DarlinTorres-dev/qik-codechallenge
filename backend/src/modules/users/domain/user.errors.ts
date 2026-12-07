import { DomainError } from '../../../common/errors/domain.error';

export class EmailAlreadyRegisteredError extends DomainError {
  readonly code = 'EMAIL_ALREADY_REGISTERED';

  constructor() {
    super('An account with this email already exists');
  }
}

export class UserNotFoundError extends DomainError {
  readonly code = 'NOT_FOUND';

  constructor() {
    super('User not found');
  }
}
