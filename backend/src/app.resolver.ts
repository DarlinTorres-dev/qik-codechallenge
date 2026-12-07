import { Query, Resolver } from '@nestjs/graphql';

/**
 * GraphQL requires a schema with at least one Query. This placeholder keeps the endpoint
 * bootable until the accounts and ledger modules add their real queries.
 */
@Resolver()
export class AppResolver {
  @Query(() => String, { description: 'Returns "pong". Checks that the GraphQL endpoint is up.' })
  ping(): string {
    return 'pong';
  }
}
