import { applyEnv } from './small-env';

/** The test suite is silent by default; the logging spec needs real INFO-level output. */
applyEnv({ LOG_LEVEL: 'info' });
