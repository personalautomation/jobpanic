// The user's configuration on the disk (docs/config.md): <root>\config\jobpanic.json, read again when it changes. The first
// one is made from what was in effect before (the questions of shared/default-config.ts, rules/profile(.local).md and
// rules/fit(.local).md), so that the analysis goes on as it was.
import fs from 'node:fs';
import path from 'node:path';
import { type UserConfig, config, isConfig, newer, setConfig } from '../../shared/config.ts';
import { DEFAULT_CONFIG } from '../../shared/default-config.ts';
import { errorText } from '../../shared/problems.ts';
import { ruleFile } from './config.ts';
import { type Folders, rootPathOf } from './routes/common.ts';
import { savedSettings } from './saved-settings.ts';

export const configFile = (s?: Folders) => path.join(rootPathOf(s ?? savedSettings() ?? undefined), 'config', 'jobpanic.json');

const readRule = (name: string) => {
  try {
    return fs.readFileSync(ruleFile(name), 'utf8');
  } catch {
    return '';
  }
};

/** What was in effect before the configuration existed. */
export const firstConfig = (): UserConfig => ({ ...DEFAULT_CONFIG, profile: readRule('profile.md'), fit: readRule('fit.md') });

let loaded: { file: string; mtime: number } | undefined;
// Until a file is read: what was in effect before (never the built-in one with no profile), also when the file is broken.
setConfig(firstConfig());

/**
 * Makes the configuration on the disk the one in effect (shared/config.ts config()); writes the first one when there is
 * none. One that cannot be read keeps the one in effect, with a line in the journal: an analysis never waits for it.
 */
export function useUserConfig(s?: Folders): UserConfig {
  const file = configFile(s);
  let mtime: number | undefined;
  try {
    mtime = fs.statSync(file).mtimeMs;
    if (loaded?.file === file && loaded.mtime === mtime) return config();
    loaded = { file, mtime }; // a broken one too: read again when it changes, not on every request
    const read: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!isConfig(read)) throw new Error('not a configuration');
    setConfig(read);
  } catch (e) {
    try {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT' && fs.existsSync(path.dirname(path.dirname(file)))) writeUserConfig(firstConfig(), s); // from the rules, never the copy in memory (another root folder gets no copy of it); the browser's newer copy then wins
      else console.warn(`configuration ${file} not read: ${errorText(e)}`);
    } catch (w) {
      // A request never fails for it: the one in effect stays.
      console.warn(`configuration ${file} not written: ${errorText(w)}`);
    }
  }
  return config();
}

/** Writes it (by a rename: never half a file) and makes it the one in effect. */
export function writeUserConfig(c: UserConfig, s?: Folders): void {
  const file = configFile(s);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(c, null, 2) + '\n');
  fs.renameSync(tmp, file);
  setConfig(c);
  loaded = { file, mtime: fs.statSync(file).mtimeMs };
}

/** A copy from the browser: kept when it is newer than the one on the disk. Returns the one in effect. */
export function offerUserConfig(given: unknown, s?: Folders): UserConfig {
  const now = useUserConfig(s);
  if (isConfig(given) && newer(now, given) === given) writeUserConfig(given, s);
  return config();
}
