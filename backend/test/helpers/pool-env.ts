import { applyEnv } from './small-env';

/** A tiny pool with a short wait for a connection, to prove waiting is bounded, not endless. */
applyEnv({
  DB_POOL_MAX: '2',
  DB_POOL_CONNECTION_TIMEOUT_MS: '500',
  LEDGER_LOCK_TIMEOUT_MS: '5000',
});
