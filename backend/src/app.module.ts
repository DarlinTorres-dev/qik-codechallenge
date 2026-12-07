import { ApolloServerPluginLandingPageLocalDefault } from '@apollo/server/plugin/landingPage/default';
import { ApolloDriver, ApolloDriverConfig } from '@nestjs/apollo';
import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_FILTER } from '@nestjs/core';
import { GraphQLModule } from '@nestjs/graphql';
import type { Request } from 'express';
import { PinoLogger } from 'nestjs-pino';
import { join } from 'node:path';
import { AppResolver } from './app.resolver';
import { RedisModule } from './cache/redis.module';
import { DomainExceptionFilter } from './common/errors/domain-exception.filter';
import { createGraphQlErrorFormatter } from './common/errors/graphql-error-formatter';
import { type EnvironmentVariables, envValidationSchema } from './config/env.validation';
import { DatabaseModule } from './database/database.module';
import { HealthModule } from './health/health.module';
import { graphqlLoggingPlugin } from './logging/graphql-logging.plugin';
import { LoggingModule } from './logging/logging.module';
import { AccountsModule } from './modules/accounts/accounts.module';
import { AuthModule } from './modules/auth/auth.module';
import { LedgerModule } from './modules/ledger/ledger.module';
import { UsersModule } from './modules/users/users.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validationSchema: envValidationSchema,
      validationOptions: { abortEarly: false }, // report ALL invalid variables at once
    }),
    LoggingModule,
    DatabaseModule,
    RedisModule,
    GraphQLModule.forRootAsync<ApolloDriverConfig>({
      driver: ApolloDriver,
      inject: [ConfigService, PinoLogger],
      useFactory: (config: ConfigService<EnvironmentVariables, true>, logger: PinoLogger) => {
        const isProduction = config.get('NODE_ENV', { infer: true }) === 'production';
        return {
          // Code-first: the schema is generated from TypeScript classes and written to a file
          // that is committed, so API changes show up in code review.
          autoSchemaFile: join(process.cwd(), 'src', 'schema.gql'),
          sortSchema: true,
          playground: false, // deprecated GraphQL Playground; Apollo Sandbox is served instead
          introspection: !isProduction,
          includeStacktraceInErrorResponses: !isProduction,
          formatError: createGraphQlErrorFormatter(isProduction),
          // Explicit, because relying on Apollo's NODE_ENV-based default proved unreliable here.
          plugins: [
            graphqlLoggingPlugin(logger), // failed operations would otherwise hide behind HTTP 200
            ...(isProduction ? [] : [ApolloServerPluginLandingPageLocalDefault()]),
          ],
          // Exposes the HTTP request to guards and decorators (JWT guard, @CurrentUser()).
          context: ({ req }: { req: Request }) => ({ req }),
        };
      },
    }),
    UsersModule,
    AuthModule,
    AccountsModule,
    LedgerModule,
    HealthModule,
  ],
  providers: [AppResolver, { provide: APP_FILTER, useClass: DomainExceptionFilter }],
})
export class AppModule {}
