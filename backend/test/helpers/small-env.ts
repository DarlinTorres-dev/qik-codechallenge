/**
 * Environment presets for specs that need a specific configuration. AppModule validates the
 * environment when it is imported, so a spec must import ONE of these modules FIRST. Jest gives
 * every test file its own copy of process.env, so nothing leaks to other files.
 *
 * This file is a plain list of side-effect-free constants; the presets themselves are the
 * `*-env.ts` siblings that import `applyEnv`.
 */
export function applyEnv(values: Record<string, string>): void {
  for (const [key, value] of Object.entries(values)) {
    process.env[key] = value;
  }
}
