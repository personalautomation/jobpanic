// The root the database belongs to, set by hand when the folder was moved (docs/storage.md): npm run root -- "<folder>".
import { toLinuxPath } from '../src/config.ts';
import { backup, setRoot } from '../src/store.ts';

const folder = process.argv[2]?.trim();
if (!folder) {
  console.error('npm run root -- "<the folder of the vacancies>"');
  process.exit(1);
}
setRoot(toLinuxPath(folder));
backup(); // the copy in Documents too: the timer of a write does not outlive this script
console.log(`root: ${toLinuxPath(folder)}. Restart the companion: systemctl --user restart jobpanic-companion`);
