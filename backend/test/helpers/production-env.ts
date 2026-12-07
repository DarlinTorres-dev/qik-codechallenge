import { randomBytes } from 'node:crypto';

/**
 * Import this module FIRST in a spec that must boot the app in production mode: AppModule
 * validates the environment when it is imported, so these values must already be in place.
 * Jest gives every test file its own copy of process.env, so nothing leaks to other files.
 */
process.env.NODE_ENV = 'production';
process.env.JWT_SECRET = randomBytes(32).toString('hex'); // 32 random bytes, as in real production
process.env.BCRYPT_COST = '12'; // production floor
process.env.AUTH_RATE_LIMIT = '10';
process.env.AUTH_RATE_TTL_SECONDS = '60';
process.env.USER_RATE_LIMIT = '60'; // production allows at most 300 per window
process.env.USER_RATE_TTL_SECONDS = '60';
