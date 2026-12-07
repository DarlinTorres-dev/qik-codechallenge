import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import type { EnvironmentVariables } from '../config/env.validation';
import { buildDataSourceOptions } from './database.config';

@Module({
  imports: [
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<EnvironmentVariables, true>) =>
        buildDataSourceOptions({
          host: config.get('DB_HOST', { infer: true }),
          port: config.get('DB_PORT', { infer: true }),
          username: config.get('DB_USERNAME', { infer: true }),
          password: config.get('DB_PASSWORD', { infer: true }),
          database: config.get('DB_NAME', { infer: true }),
          pool: {
            max: config.get('DB_POOL_MAX', { infer: true }),
            connectionTimeoutMillis: config.get('DB_POOL_CONNECTION_TIMEOUT_MS', { infer: true }),
            idleTimeoutMillis: config.get('DB_POOL_IDLE_TIMEOUT_MS', { infer: true }),
          },
        }),
    }),
  ],
})
export class DatabaseModule {}
