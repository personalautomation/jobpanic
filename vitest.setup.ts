// The companion's database is in memory in tests (companion/src/store.ts): every test starts with it empty.
import { beforeEach } from 'vitest';
import { resetStore } from './companion/src/store.ts';

beforeEach(() => resetStore());
