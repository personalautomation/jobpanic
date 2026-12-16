// The root the database belongs to, set by hand when the folder was moved (docs/storage.md): npm run root -- "<folder>"
// ["<sessions folder>"; without it the settings' own when kept apart from the old root's, else JOBPANIC_SESSIONS_DIR (a test
// or second companion's, as its DEFAULT_SESSIONS_DIR), else <folder>\sessions].
import path from 'node:path';
import { DEFAULT_ROOT_DIR, toLinuxPath } from '../src/config.ts';
import { savedSettings } from '../src/saved-settings.ts';
import { backup, folderKey, setRoot } from '../src/store.ts';
import { sessionsDirOf } from '../src/routes/common.ts';
import { setSessionsDir } from '../src/session-docs.ts';

const folder = process.argv[2]?.trim();
if (!folder) {
  console.error('npm run root -- "<the folder of the vacancies>" ["<the sessions folder>"]');
  process.exit(1);
}
setRoot(toLinuxPath(folder));
// Without it, the one the companion will use with this root: the settings' own when it is kept apart from the old root's, else
// the one its environment names, else <folder>\sessions.
const saved = savedSettings();
const apart = saved?.sessionsDir?.trim() && folderKey(toLinuxPath(saved.sessionsDir)) !== folderKey(path.join(toLinuxPath(saved.rootDir || DEFAULT_ROOT_DIR), 'sessions'));
const sessions = toLinuxPath(process.argv[3]?.trim() || sessionsDirOf({ sessionsDir: apart ? saved!.sessionsDir : process.env.JOBPANIC_SESSIONS_DIR, rootDir: folder }));
setSessionsDir(sessions);
try {
  backup(); // the copy in Documents too: the timer of a write does not outlive this script
} catch (e) {
  console.error(`the copy in Documents not made (the companion makes it at its next change): ${(e as Error).message}`);
}
console.log(`root: ${toLinuxPath(folder)}, sessions: ${sessions}. Restart the companion: systemctl --user restart jobpanic-companion`);
