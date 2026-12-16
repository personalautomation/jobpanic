// The root the database belongs to, set by hand when the folder was moved (docs/storage.md): npm run root -- "<folder>"
// ["<sessions folder>"; without it the one the settings keep apart from the root, else <folder>\sessions].
import { DEFAULT_ROOT_DIR, toLinuxPath } from '../src/config.ts';
import { savedSettings } from '../src/saved-settings.ts';
import { backup, folderKey, setRoot } from '../src/store.ts';
import { setSessionsDir } from '../src/session-docs.ts';
import path from 'node:path';

const folder = process.argv[2]?.trim();
if (!folder) {
  console.error('npm run root -- "<the folder of the vacancies>" ["<the sessions folder>"]');
  process.exit(1);
}
setRoot(toLinuxPath(folder));
// Without it, a sessions folder the settings keep apart from the root stays; else the one in the root.
const saved = savedSettings();
const apart = saved?.sessionsDir && folderKey(toLinuxPath(saved.sessionsDir)) !== folderKey(path.join(toLinuxPath(saved.rootDir || DEFAULT_ROOT_DIR), 'sessions'));
const sessions = process.argv[3]?.trim() ? toLinuxPath(process.argv[3].trim()) : apart ? toLinuxPath(saved.sessionsDir!) : path.join(toLinuxPath(folder), 'sessions');
setSessionsDir(sessions);
try {
  backup(); // the copy in Documents too: the timer of a write does not outlive this script
} catch (e) {
  console.error(`the copy in Documents not made (the companion makes it at its next change): ${(e as Error).message}`);
}
console.log(`root: ${toLinuxPath(folder)}, sessions: ${sessions}. Restart the companion: systemctl --user restart jobpanic-companion`);
