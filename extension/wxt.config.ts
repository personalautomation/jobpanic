import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'wxt';

// Build id = build time. Baked into the code and written to build.json next to the manifest, so the
// panel can compare its own build with the newest one in the folder Chrome loads (via the companion).
const BUILD_ID = new Date().toISOString();

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Not minified: Chrome's error list then names the function. Loaded from the disk, so the size does not matter.
  vite: () => ({ define: { __BUILD_ID__: JSON.stringify(BUILD_ID) }, build: { minify: false } }),
  hooks: {
    'build:done': (wxt) => {
      fs.writeFileSync(path.join(wxt.config.outDir, 'build.json'), JSON.stringify({ buildId: BUILD_ID }) + '\n');
    },
  },
  manifest: {
    name: 'JobPanic',
    // Chrome allows 132 characters. Not translated (see CLAUDE.md).
    description: 'Less effort, less panic: job fit check, tailored resume, application tracking. No data collected, all stored locally.',
    // webNavigation: a frame of the page was loaded (forms are often in one), see lib/forms.ts.
    // unlimitedStorage: the copy of the analyses (IndexedDB) is never evicted; shows no warning.
    permissions: ['sidePanel', 'storage', 'unlimitedStorage', 'scripting', 'activeTab', 'tabs', 'webNavigation', 'declarativeNetRequestWithHostAccess'],
    host_permissions: ['<all_urls>'],
    action: { default_title: 'JobPanic: less effort, less panic' },
  },
});
