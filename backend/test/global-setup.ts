import { execSync } from 'node:child_process';
import './setup-env';

/**
 * Brings the isolated test database to the latest schema once per e2e run, using the very
 * same CLI command as development and production (`npm run migration:run`). If a migration
 * is broken, the e2e suite fails here instead of hiding the problem.
 */
export default function globalSetup(): void {
  execSync('npm run migration:run', { stdio: 'pipe', env: process.env });
}
