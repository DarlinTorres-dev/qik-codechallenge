import { applyEnv } from './small-env';

/** 5 mutations per user per 3-second window: small enough to hit, short enough to see it reset. */
applyEnv({ USER_RATE_LIMIT: '5', USER_RATE_TTL_SECONDS: '3' });
