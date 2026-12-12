import { applyEnv } from './small-env';

/**
 * One trusted proxy hop in front of the app, as behind a PaaS load balancer. Import this module
 * FIRST in a spec: AppModule validates the environment when it is imported.
 */
applyEnv({ TRUST_PROXY: '1' });
