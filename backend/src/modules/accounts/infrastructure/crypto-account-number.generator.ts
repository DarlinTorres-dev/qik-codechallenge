import { Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { generateAccountNumber } from '../domain/account-number';
import { AccountNumberGenerator } from '../domain/ports';

/** Uses the OS CSPRNG (`crypto.randomInt`, unbiased), never `Math.random()`: numbers are unpredictable. */
@Injectable()
export class CryptoAccountNumberGenerator extends AccountNumberGenerator {
  generate(): string {
    return generateAccountNumber(() => randomInt(0, 10));
  }
}
