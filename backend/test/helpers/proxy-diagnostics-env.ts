import { applyEnv } from './small-env';

/** The secret the e2e specs send in X-Diag-Token. */
export const DIAGNOSTICS_TEST_TOKEN = 'e2e-diagnostics-secret-0123456789abcdef0123456789';

/**
 * Switches the temporary proxy diagnostics on, behind two trusted proxy hops (what is under test). Import this
 * module FIRST in a spec: AppModule validates the environment when it is imported.
 */
applyEnv({
  PROXY_DIAGNOSTICS: 'true',
  PROXY_DIAGNOSTICS_TOKEN: DIAGNOSTICS_TEST_TOKEN,
  TRUST_PROXY: '2',
});
