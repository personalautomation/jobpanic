// The extension's pages built as a website for the phone (docs/mobile.md): `npm run build:web` into .output/web, served by
// the companion at /app/ (companion/src/phone.ts). The same code: `browser.*` is web/browser.ts, put into every module that
// uses it (as WXT puts its own), and ON_PHONE (lib/platform.ts) is true.
import fs from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const root = path.resolve(import.meta.dirname, '..');
const shim = path.resolve(import.meta.dirname, 'browser.ts');
/** The build's time (the badge, the log); its code is "web": no "⟳ Update", a page is read anew each time (no-cache). */
const BUILT = new Date().toISOString();
const PAGES = ['dashboard', 'vacancy', 'chat', 'hirify', 'options', 'sidepanel', 'waiting'];

export default defineConfig({
  root,
  base: '/app/',
  publicDir: path.resolve(root, 'public'),
  define: { 'import.meta.env.JOBPANIC_WEB': 'true' },
  plugins: [
    react(),
    {
      name: 'jobpanic-browser-shim',
      enforce: 'pre',
      transform(code, id) {
        if (id.startsWith(import.meta.dirname) || !/\.tsx?$/.test(id) || id.includes('node_modules')) return;
        if (!/\bbrowser\./.test(code)) return;
        return { code: `import { browser } from ${JSON.stringify(shim)};\n${code}`, map: null };
      },
    },
    {
      // A phone's page: its width, the app's manifest (installed, it is in "Share"), its service worker.
      name: 'jobpanic-phone-html',
      transformIndexHtml: (html) =>
        html
          .replace(/<meta name="viewport"[^>]*>/, '')
          .replace(
            '<head>',
            `<head><meta name="jobpanic-built" content="${BUILT}"><meta name="jobpanic-code" content="web"><meta name="jobpanic-background" content="web">` +
              '<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#1f2937">' +
              '<link rel="manifest" href="/app/manifest.webmanifest"><link rel="icon" href="/app/icon/96.png">' +
              `<script>navigator.serviceWorker?.register('/app/sw.js', { scope: '/app/' })</script>`,
          ),
    },
    {
      // dashboard.html, not entrypoints/dashboard/index.html: the addresses the code makes with getURL, as in the extension.
      name: 'jobpanic-page-names',
      enforce: 'post',
      generateBundle(_o, bundle) {
        this.emitFile({ type: 'asset', fileName: 'build.json', source: JSON.stringify({ buildId: BUILT, background: 'web', pages: {} }) });
        for (const f of ['manifest.webmanifest', 'sw.js'])
          this.emitFile({ type: 'asset', fileName: f, source: fs.readFileSync(path.resolve(import.meta.dirname, 'static', f)) });
        for (const [name, file] of Object.entries(bundle)) {
          const m = /^(?:entrypoints\/([^/]+)\/index|web\/(share))\.html$/.exec(name);
          if (!m) continue;
          file.fileName = `${m[1] ?? m[2]}.html`;
        }
      },
    },
  ],
  build: {
    outDir: path.resolve(root, '.output/web'),
    emptyOutDir: true,
    minify: false, // as the extension's: stacks with names; capturePage is found by its name (web/vacancy-tab.ts)
    rollupOptions: {
      input: {
        ...Object.fromEntries(PAGES.map((p) => [p, path.resolve(root, `entrypoints/${p}/index.html`)])),
        share: path.resolve(import.meta.dirname, 'share.html'),
      },
    },
  },
});
