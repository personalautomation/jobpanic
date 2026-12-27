import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from 'wxt';

/**
 * After the build: which code each page and the background is (lib/version.ts, lib/BuildBadge.tsx). A page's hash is that
 * of its HTML before the stamp: it names its scripts and styles by their content hashes, which change with anything they
 * import, lazy imports' CSS too. Files read by a fixed name each time are not in it, nor need be: form-recorder.js is
 * injected from the disk anew (lib/forms.ts), build.json is read. The background's covers background.js and the manifest. Each page gets its own as <meta>,
 * background.js in place of the placeholders, and build.json lists them all. Nothing of it is in the bundled code, so a page
 * whose code did not change keeps its files byte for byte (the build is deterministic) and is not asked to reload.
 */
function stamp(dir: string) {
  const built = new Date().toISOString();
  const file = (f: string) => path.join(dir, f);
  const hash = (files: string[]) => {
    const h = crypto.createHash('sha256');
    for (const f of files) h.update(f).update(fs.readFileSync(file(f)));
    return h.digest('hex').slice(0, 16);
  };
  const background = hash(['background.js', 'manifest.json']);
  const pages = Object.fromEntries(fs.readdirSync(dir).filter((f) => f.endsWith('.html')).map((f) => [f, hash([f])]));
  for (const [f, code] of Object.entries(pages)) {
    const metas = [['built', built], ['code', code], ['background', background]].map(([k, v]) => `<meta name="jobpanic-${k}" content="${v}">`).join('');
    fs.writeFileSync(file(f), fs.readFileSync(file(f), 'utf8').replace('<head>', `<head>${metas}`));
  }
  const js = fs.readFileSync(file('background.js'), 'utf8');
  fs.writeFileSync(file('background.js'), js.replaceAll('__JOBPANIC_BUILT__', built).replaceAll('__JOBPANIC_CODE__', background));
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
    // The extension's id, whatever folder it is loaded from (khbiflcjmbkdflllnfkcompiepmgipbo): without it the id is the
    // folder's, and a moved folder is another extension with empty storage (lib/transfer.ts moves the data once).
    key: 'MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAqAJ6I1MiP0AxYoS3rkt2aKrLY/SrKKouMtC7go4X0EvzmkLcGluAR35988wE97LYnGQnSrpAcLAPI96EB2lXdiun5IeHuy1ruoWd/LVDJKSJgAw2XTjKGDf5ONDQfGqBCsgEbL/fQImqdEd3CPyQuG1bK1MLCkyeeM95a0rJdQKWkqUmohfbNQgEzfUpqlOlYHe1oI2rcgsVcc3QNAAn3EyKu1UZM3/sVcwnc0aydz4HxG0EQJjej3/2wQqdtS/jKA5OvHR96W+1RpzhmTZKYIAUXQxJ0x2FxLoNLsC2DTV6D2MdadDqobmoBPWhY70w1DBv2VirkvXmR1p3W6/9/QIDAQAB',
    // The repository: install options, the wiki, the quick start ("Website" in chrome://extensions).
    homepage_url: 'https://github.com/personalautomation/jobpanic',
    // Chrome allows 132 characters. Not translated (see CLAUDE.md).
    description: 'Less effort, less panic: job fit check, tailored resume, application tracking. No data collected, all stored locally.',
    // webNavigation: a frame of the page was loaded (forms are often in one), see lib/forms.ts.
    // webRequest: the requests of the panel's tab around a press in a form, only observed (lib/form-traffic.ts).
    // unlimitedStorage: the copy of the analyses (IndexedDB) is never evicted; shows no warning.
    // alarms: the forms prepared ahead are looked for every 10 minutes (lib/form-prep.ts), and a build waiting (lib/update.ts); shows no warning.
    permissions: ['sidePanel', 'storage', 'unlimitedStorage', 'scripting', 'activeTab', 'tabs', 'webNavigation', 'webRequest', 'alarms'],
    host_permissions: ['<all_urls>'],
    action: { default_title: 'JobPanic: less effort, less panic' },
  },
});
