import { Query, Resolver } from '@nestjs/graphql';
import { Public } from './common/auth/public.decorator';

/** Unauthenticated GraphQL liveness check. */
@Resolver()
export class AppResolver {
  @Public()
  @Query(() => String, { description: 'Returns "pong". Checks that the GraphQL endpoint is up.' })
  ping(): string {
    return 'pong';
  }
}
