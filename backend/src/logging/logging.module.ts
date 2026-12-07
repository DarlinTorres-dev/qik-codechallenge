import { Global, Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { LoggerModule } from 'nestjs-pino';
import type { DestinationStream } from 'pino';
import type { EnvironmentVariables } from '../config/env.validation';
import { buildPinoHttpOptions } from './logger.config';

/** Where log lines are written. Undefined = stdout; tests replace it to capture and inspect them. */
export const LOG_STREAM = Symbol('LOG_STREAM');

@Global()
@Module({
  providers: [{ provide: LOG_STREAM, useValue: undefined }],
  exports: [LOG_STREAM],
})
export class LogStreamModule {}

/** Structured JSON logging (pino): one line per request, with a request id and the user id. */
@Module({
  imports: [
    LogStreamModule,
    LoggerModule.forRootAsync({
      imports: [LogStreamModule],
      inject: [ConfigService, LOG_STREAM],
      useFactory: (
        config: ConfigService<EnvironmentVariables, true>,
        stream: DestinationStream | undefined,
      ) => ({
        pinoHttp: buildPinoHttpOptions({ level: config.get('LOG_LEVEL', { infer: true }), stream }),
      }),
    }),
  ],
})
export class LoggingModule {}
