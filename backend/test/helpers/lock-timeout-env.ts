import { applyEnv } from './small-env';

/** A 300 ms wait for an account lock, so the LEDGER_BUSY path can be exercised quickly. */
applyEnv({ LEDGER_LOCK_TIMEOUT_MS: '300' });
