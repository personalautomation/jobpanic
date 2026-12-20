// The phone's app (docs/mobile.md) needs a service worker to be installed, and installed to be in "Share". It keeps
// nothing: every request goes to the companion as it would without it. A page that does not come says why, in place
// of the phone's "cannot connect to the site" (the same causes and words as phoneOffline in lib/companion.ts):
// without Tailscale the tailnet's name is not found, which fails at once; a laptop asleep or off is silent; a companion
// that is off, `tailscale serve` answers with 502.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

const FAST_MS = 2500;
const SILENT_MS = 15000;

const WORDS = {
  tailscale: [
    'Похоже, на телефоне выключен Tailscale (или нет интернета). Включите Tailscale и нажмите «Ещё раз».',
    'Tailscale seems to be off on the phone (or there is no internet). Turn Tailscale on and tap "Try again".',
  ],
  laptop: [
    'Компьютер не отвечает через Tailscale: он спит, выключен или без интернета.',
    'The laptop does not answer through Tailscale: it is asleep, off or without internet.',
  ],
  companion: [
    'Компьютер на связи, но companion не запущен. В WSL: systemctl --user restart jobpanic-companion',
    'The laptop is there, but the companion is not running. In WSL: systemctl --user restart jobpanic-companion',
  ],
};

// The language setting is in the app's storage, which a page that did not load cannot read: both, the phone's first.
function page(cause) {
  const [ru, en] = WORDS[cause];
  const first = (self.navigator.language || '').startsWith('ru');
  const lines = first ? [['Нет связи с компьютером', ru, 'Ещё раз'], ['No connection to the laptop', en, 'Try again']] : [['No connection to the laptop', en, 'Try again'], ['Нет связи с компьютером', ru, 'Ещё раз']];
  const [[title, text, again], [title2, text2]] = lines;
  const html = `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>JobPanic</title><style>body{font:16px system-ui,sans-serif;margin:0;padding:32px 20px;color:#1f2937}h1{font-size:20px;margin:0 0 12px}
p{line-height:1.45;margin:0 0 16px}.other{color:#6b7280;font-size:14px;margin-top:28px}button{font:inherit;padding:10px 20px;border:0;border-radius:8px;background:#1f2937;color:#fff}</style></head>
<body><h1>${title}</h1><p>${text}</p><button onclick="location.reload()">${again}</button>
<div class="other"><b>${title2}</b><p>${text2}</p></div></body></html>`;
  return new Response(html, { status: 503, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
}

self.addEventListener('fetch', (e) => {
  if (e.request.mode !== 'navigate') return;
  e.respondWith(
    (async () => {
      const start = Date.now();
      try {
        // The request as it is (another init would change its mode and redirects); a silent laptop is not waited for.
        const silent = new Promise((_, no) => setTimeout(() => no(new DOMException('silent', 'TimeoutError')), SILENT_MS));
        const res = await Promise.race([fetch(e.request), silent]);
        return res.status === 502 ? page('companion') : res;
      } catch (err) {
        return page(err.name !== 'TimeoutError' && Date.now() - start < FAST_MS ? 'tailscale' : 'laptop');
      }
    })(),
  );
});
