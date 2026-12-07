import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GetCurrentUserUseCase } from './application/get-current-user.use-case';
import { UserRepository } from './domain/user.repository';
import { TypeOrmUserRepository } from './infrastructure/typeorm-user.repository';
import { UserEntity } from './infrastructure/user.entity';
import { UsersResolver } from './presentation/users.resolver';

@Module({
  imports: [TypeOrmModule.forFeature([UserEntity])],
  providers: [
    { provide: UserRepository, useClass: TypeOrmUserRepository },
    GetCurrentUserUseCase,
    UsersResolver,
  ],
  exports: [UserRepository, GetCurrentUserUseCase],
})
export class UsersModule {}
