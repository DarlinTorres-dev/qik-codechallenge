import { Query, Resolver } from '@nestjs/graphql';
import type { AuthenticatedUser } from '../../../common/auth/authenticated-request';
import { CurrentUser } from '../../../common/auth/current-user.decorator';
import { GetCurrentUserUseCase } from '../application/get-current-user.use-case';
import { UserDto } from './user.type';

@Resolver(() => UserDto)
export class UsersResolver {
  constructor(private readonly getCurrentUser: GetCurrentUserUseCase) {}

  @Query(() => UserDto, { description: 'The authenticated user, resolved from the access token.' })
  me(@CurrentUser() user: AuthenticatedUser): Promise<UserDto> {
    return this.getCurrentUser.execute(user.id);
  }
}
