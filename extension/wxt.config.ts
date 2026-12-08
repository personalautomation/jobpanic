import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'wxt';

/**
 * After the build: which code each page and the background is (lib/version.ts, lib/BuildBadge.tsx). A page's hash covers it
 * and every file it loads; the background's, background.js and the manifest. Each page gets its own as <meta>, the top-level
 * scripts in place of the placeholders, and build.json lists them all. Nothing of it is in the bundled code, so a page whose
 * code did not change keeps its files byte for byte (the build is deterministic) and is not asked to reload.
 */
function stamp(dir: string) {
  const built = new Date().toISOString();
  const file = (f: string) => path.join(dir, f);
  const hash = (files: string[]) => {
    const h = crypto.createHash('sha256');
    for (const f of [...files].sort()) h.update(f).update(fs.readFileSync(file(f)));
    return h.digest('hex').slice(0, 16);
  };
  // Every file a page loads, by the addresses written in it ("/chunks/x.js", "./x.js", "/assets/x.css"; a lazy import's
  // list, __vite__mapDeps, has them from the root without the slash: "assets/x.css").
  const loads = (f: string, seen = new Set<string>()): Set<string> => {
    if (seen.has(f) || !fs.existsSync(file(f))) return seen;
    seen.add(f);
    for (const [, ref] of fs.readFileSync(file(f), 'utf8').matchAll(/["'(]((?:\.{0,2}\/|chunks\/|assets\/)[\w./-]+\.(?:js|css))["')]/g))
      loads(path.posix.normalize(!ref ? f : ref.startsWith('.') ? path.posix.join(path.posix.dirname(f), ref) : ref.replace(/^\//, '')), seen);
    return seen;
  };
  const top = fs.readdirSync(dir);
  const background = hash(['background.js', 'manifest.json']);
  const pages = Object.fromEntries(top.filter((f) => f.endsWith('.html')).map((f) => [f, hash([...loads(f)])]));
  for (const [f, code] of Object.entries(pages)) {
    const metas = [['built', built], ['code', code], ['background', background]].map(([k, v]) => `<meta name="jobpanic-${k}" content="${v}">`).join('');
    fs.writeFileSync(file(f), fs.readFileSync(file(f), 'utf8').replace('<head>', `<head>${metas}`));
  }
  for (const f of top.filter((f) => f.endsWith('.js'))) {
    const code = f === 'background.js' ? background : hash([f]);
    fs.writeFileSync(file(f), fs.readFileSync(file(f), 'utf8').replaceAll('__JOBPANIC_BUILT__', built).replaceAll('__JOBPANIC_CODE__', code));
  }
  fs.writeFileSync(file('build.json'), JSON.stringify({ buildId: built, background, pages }, null, 1) + '\n');
}

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  // Not minified: Chrome's error list then names the function. Loaded from the disk, so the size does not matter.
  vite: () => ({ build: { minify: false } }),
  hooks: {
    'build:done': (wxt) => stamp(wxt.config.outDir),
  },
  manifest: {
    name: 'JobPanic',
    // Chrome allows 132 characters. Not translated (see CLAUDE.md).
    description: 'Less effort, less panic: job fit check, tailored resume, application tracking. No data collected, all stored locally.',
    // webNavigation: a frame of the page was loaded (forms are often in one), see lib/forms.ts.
    // unlimitedStorage: the copy of the analyses (IndexedDB) is never evicted; shows no warning.
    permissions: ['sidePanel', 'storage', 'unlimitedStorage', 'scripting', 'activeTab', 'tabs', 'webNavigation'],
    host_permissions: ['<all_urls>'],
    action: { default_title: 'JobPanic: less effort, less panic' },
  },
});
