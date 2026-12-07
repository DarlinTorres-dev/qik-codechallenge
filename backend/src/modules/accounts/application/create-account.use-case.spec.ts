import { DomainError } from '../../../common/errors/domain.error';
import { Money } from '../../../common/money/money';
import { AccountStatus, AccountType, Currency } from '../domain/account';
import { AccountNumberTakenError } from '../domain/account.errors';
import { AccountRepository } from '../domain/ports';
import {
  InMemoryAccountRepository,
  SequenceAccountNumberGenerator,
} from '../testing/in-memory-account.repository';
import { CreateAccountUseCase } from './create-account.use-case';

const OWNER = '11111111-1111-4111-8111-111111111111';
const command = {
  ownerId: OWNER,
  name: '  Emergency fund  ',
  type: AccountType.SAVINGS,
  currency: Currency.DOP,
};

describe('CreateAccountUseCase', () => {
  let repository: InMemoryAccountRepository;

  beforeEach(() => {
    repository = new InMemoryAccountRepository();
  });

  it('opens an account for the owner with a zero balance and ACTIVE status', async () => {
    const useCase = new CreateAccountUseCase(
      repository,
      new SequenceAccountNumberGenerator(['500000000001']),
    );

    const account = await useCase.execute(command);

    expect(account).toMatchObject({
      ownerId: OWNER,
      accountNumber: '500000000001',
      name: 'Emergency fund',
      type: AccountType.SAVINGS,
      currency: Currency.DOP,
      status: AccountStatus.ACTIVE,
    });
    expect(account.balance.equals(Money.ZERO)).toBe(true);
    expect(account.balance.toString()).toBe('0.00');
  });

  it('draws a new number when the first one collides, and succeeds', async () => {
    const generator = new SequenceAccountNumberGenerator([
      '500000000001', // taken
      '500000000001', // taken again
      '500000000002',
    ]);
    const useCase = new CreateAccountUseCase(repository, generator);
    await repository.create({
      ownerId: 'someone-else',
      accountNumber: '500000000001',
      name: 'Existing',
      type: AccountType.CHECKING,
      currency: Currency.USD,
    });

    const account = await useCase.execute(command);

    expect(account.accountNumber).toBe('500000000002');
    expect(generator.calls).toBe(3);
    expect(repository.stored).toHaveLength(2);
  });

  it('gives up after 5 collisions with a plain error that is NOT a client-facing DomainError', async () => {
    const useCase = new CreateAccountUseCase(
      repository,
      new SequenceAccountNumberGenerator(['500000000001']),
    );
    await repository.create({
      ownerId: 'someone-else',
      accountNumber: '500000000001',
      name: 'Existing',
      type: AccountType.CHECKING,
      currency: Currency.USD,
    });
    repository.createCalls = 0;

    const failure = await useCase.execute(command).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect(failure).not.toBeInstanceOf(DomainError);
    expect((failure as Error).message).toMatch(/Could not allocate a unique account number/);
    expect(repository.createCalls).toBe(5);
  });

  it('does not swallow other failures: they surface at the first attempt', async () => {
    const failing = Object.assign(Object.create(AccountRepository.prototype) as AccountRepository, {
      create: jest.fn().mockRejectedValue(new Error('connection lost')),
    });
    const generator = new SequenceAccountNumberGenerator(['500000000001']);
    const useCase = new CreateAccountUseCase(failing, generator);

    await expect(useCase.execute(command)).rejects.toThrow('connection lost');
    expect(generator.calls).toBe(1);
  });

  it('only ever signals a collision with the internal error type', () => {
    expect(new AccountNumberTakenError()).not.toBeInstanceOf(DomainError);
  });
});
