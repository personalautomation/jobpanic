import { execFileSync } from 'node:child_process';
import { REPO_ROOT } from './config.ts';

/** The code this process runs, read at its start: a forgotten restart shows. */
export const VERSION = (() => {
  const git = (...args: string[]) => execFileSync('git', ['-C', REPO_ROOT, ...args], { encoding: 'utf8' }).trim();
  const startedAt = new Date().toISOString();
  try {
    return { commit: git('rev-parse', '--short', 'HEAD'), dirty: !!git('status', '--porcelain', '--', 'companion', 'shared'), startedAt };
  } catch {
    return { commit: 'unknown', dirty: false, startedAt };
  }
})();
