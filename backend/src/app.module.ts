import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { GraphQLModule } from '@nestjs/graphql';
import { join } from 'node:path';
import { AppResolver } from './app.resolver';
import { RedisModule } from './cache/redis.module';
import { type EnvironmentVariables, envValidationSchema } from './config/env.validation';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
      validationOptions: { abortEarly: false }, // report ALL invalid variables at once
    }),
    DatabaseModule,
    RedisModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) => {
        const isProduction = config.get('NODE_ENV', { infer: true }) === 'production';
        return {
          // Code-first: the schema is generated from TypeScript classes and written to a file
          // that is committed, so API changes show up in code review.
          autoSchemaFile: join(process.cwd(), 'src', 'schema.gql'),
          sortSchema: true,
          playground: false, // deprecated GraphQL Playground; Apollo Sandbox is served instead
          introspection: !isProduction,
          // Explicit, because relying on Apollo's NODE_ENV-based default proved unreliable here.
          plugins: isProduction ? [] : [ApolloServerPluginLandingPageLocalDefault()],
        };
      },
    }),
    HealthModule,
  ],
  providers: [AppResolver],
})
export class AppModule {}
