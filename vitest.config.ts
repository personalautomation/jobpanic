import { defineConfig } from 'vitest/config';

// 20 s, not the default 5: the tests of the resume's files take seconds each, longer when the machine is busy.
export default defineConfig({ test: { setupFiles: ['./vitest.setup.ts'], testTimeout: 20_000 } });
