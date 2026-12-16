// The root the database belongs to, set by hand when the folder was moved (docs/storage.md): npm run root -- "<folder>".
import { toLinuxPath } from '../src/config.ts';
import { setRoot } from '../src/store.ts';

const folder = process.argv[2]?.trim();
if (!folder) {
  console.error('npm run root -- "<the folder of the vacancies>"');
  process.exit(1);
}
setRoot(toLinuxPath(folder));
console.log(`root: ${toLinuxPath(folder)}`);
