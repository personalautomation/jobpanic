// The root the database belongs to, set by hand when the folder was moved (docs/storage.md): npm run root -- "<folder>"
// ["<sessions folder>", <folder>\sessions without it].
import { toLinuxPath } from '../src/config.ts';
import { backup, setRoot } from '../src/store.ts';
import { setSessionsDir } from '../src/session-docs.ts';
import path from 'node:path';

const folder = process.argv[2]?.trim();
if (!folder) {
  console.error('npm run root -- "<the folder of the vacancies>" ["<the sessions folder>"]');
  process.exit(1);
}
setRoot(toLinuxPath(folder));
const sessions = process.argv[3]?.trim() ? toLinuxPath(process.argv[3].trim()) : path.join(toLinuxPath(folder), 'sessions');
setSessionsDir(sessions);
try {
  backup(); // the copy in Documents too: the timer of a write does not outlive this script
} catch (e) {
  console.error(`the copy in Documents not made (the companion makes it at its next change): ${(e as Error).message}`);
}
console.log(`root: ${toLinuxPath(folder)}, sessions: ${sessions}. Restart the companion: systemctl --user restart jobpanic-companion`);
