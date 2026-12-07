import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { QueryFailedError, Repository } from 'typeorm';
import type { NewUser, User, UserWithCredentials } from '../domain/user';
import { EmailAlreadyRegisteredError } from '../domain/user.errors';
import { UserRepository } from '../domain/user.repository';
import { UserEntity } from './user.entity';

const PG_UNIQUE_VIOLATION = '23505';

@Injectable()
export class TypeOrmUserRepository extends UserRepository {
  constructor(@InjectRepository(UserEntity) private readonly users: Repository<UserEntity>) {
    super();
  }

  async create(newUser: NewUser): Promise<User> {
    try {
      // Insert and let the UNIQUE constraint decide. A "check, then insert" would let two
      // concurrent registrations both pass the check; the constraint is the only real guard.
      const saved = await this.users.save(this.users.create(newUser));
      return toUser(saved);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new EmailAlreadyRegisteredError();
      }
      throw error;
    }
  }

  async findById(id: string): Promise<User | null> {
    const entity = await this.users.findOneBy({ id });
    return entity ? toUser(entity) : null;
  }

  async findByEmailWithCredentials(email: string): Promise<UserWithCredentials | null> {
    const entity = await this.users
      .createQueryBuilder('user')
      .addSelect('user.passwordHash')
      .where('user.email = :email', { email })
      .getOne();
    return entity ? { ...toUser(entity), passwordHash: entity.passwordHash } : null;
  }
}

function toUser(entity: UserEntity): User {
  return {
    id: entity.id,
    email: entity.email,
    fullName: entity.fullName,
    createdAt: entity.createdAt,
  };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code === PG_UNIQUE_VIOLATION
  );
}
