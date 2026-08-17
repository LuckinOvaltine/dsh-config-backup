import { homedir } from 'node:os'
import { join } from 'node:path'

/**
 * Resolve the DSH home directory: `$DSH_HOME` when set, else `~/.dsh`.
 * `dsh-home-paths` is not registered as a host service key, so this mirrors
 * the runtime's own fallback.
 */
export function resolveDshHome(env: NodeJS.ProcessEnv = process.env): string {
  return env.DSH_HOME ?? join(homedir(), '.dsh')
}
