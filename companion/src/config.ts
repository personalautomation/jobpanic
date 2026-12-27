import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { localRuleName } from '../../shared/prompt.ts';

/** Our extension's origin, by the id its manifest's key gives (docs/config.md). */
export const EXTENSION_ORIGIN = 'chrome-extension://khbiflcjmbkdflllnfkcompiepmgipbo';
export const REPO_ROOT = path.resolve(import.meta.dirname, '..', '..');
export const RULES_DIR = path.join(REPO_ROOT, 'rules');
/** A rule file, or its own copy when there is one: rules/profile.local.md wins over rules/profile.md. The .local files are
 *  the user's and stay out of git; the others are the published example. */
export function ruleFile(name: string): string {
  const local = path.join(RULES_DIR, localRuleName(name));
  return fs.existsSync(local) ? local : path.join(RULES_DIR, name);
}
export const WIN_HOME = process.env.WIN_HOME ?? findWindowsHome();
export const DEFAULT_ROOT_DIR = process.env.JOBPANIC_ROOT_DIR || path.join(WIN_HOME, 'Downloads', 'JobPanic');
export const DEFAULT_SESSIONS_DIR = process.env.JOBPANIC_SESSIONS_DIR || path.join(DEFAULT_ROOT_DIR, 'sessions');
export const PORT = Number(process.env.PORT ?? 7878);
export const DISTRO = process.env.WSL_DISTRO_NAME ?? 'Ubuntu';

export const CLAUDE_BIN = (() => {
  if (process.env.CLAUDE_BIN) return process.env.CLAUDE_BIN;
  const local = path.join(os.homedir(), '.local', 'bin', 'claude');
  return fs.existsSync(local) ? local : 'claude';
})();

export const WT_EXE = process.env.WT_EXE ?? path.join(WIN_HOME, 'AppData/Local/Microsoft/WindowsApps/wt.exe');

/** The Windows profile folder (/mnt/c/Users/<name>): the one with Windows Terminal installed. */
function findWindowsHome(): string {
  const users = '/mnt/c/Users';
  try {
    for (const u of fs.readdirSync(users)) {
      if (fs.existsSync(path.join(users, u, 'AppData/Local/Microsoft/WindowsApps/wt.exe'))) return path.join(users, u);
    }
  } catch {}
  return path.join(users, os.userInfo().username);
}

/** Accepts Linux paths, Windows drive paths (C:\...) and WSL UNC paths (\\wsl.localhost\Ubuntu\...). */
export function toLinuxPath(p: string): string {
  const s = p.trim();
  const unc = s.match(/^\\\\wsl(?:\.localhost|\$)\\[^\\]+(\\.*)?$/i);
  if (unc) return (unc[1] ?? '\\').replace(/\\/g, '/');
  const drive = s.match(/^([a-zA-Z]):[\\/](.*)$/);
  if (drive) return `/mnt/${drive[1]!.toLowerCase()}/${drive[2]!.replace(/\\/g, '/')}`;
  return s;
}

/** Path to show the user on Windows (for Explorer). */
export function toWindowsPath(p: string): string {
  const m = p.match(/^\/mnt\/([a-z])\/(.*)$/);
  if (m) return `${m[1]!.toUpperCase()}:\\${m[2]!.replace(/\//g, '\\')}`;
  return `\\\\wsl.localhost\\${DISTRO}${p.replace(/\//g, '\\')}`;
}
