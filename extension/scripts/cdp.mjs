#!/usr/bin/env node
// The test browser (chrome-debug, port 9222) with JobPanic's Linux build loaded: chrome-devtools MCP refuses
// chrome-extension:// pages without --categoryExtensions, so this talks to the page over CDP itself.
//   node scripts/cdp.mjs open <path, e.g. vacancy.html?id=…>      a new tab with the extension's page
//   node scripts/cdp.mjs shot <part of the tab's URL> <file.png> [width] [full]   a screenshot (full = whole page)
//   node scripts/cdp.mjs eval <part of the tab's URL> '<js expression>'          its value as JSON
//   node scripts/cdp.mjs reload <part of the tab's URL>
//   node scripts/cdp.mjs load      the build (re)loaded: Chrome drops the extension when `wxt build` replaces its folder
// The extension's id comes from the manifest's key (wxt.config.ts), whatever its folder (.output/chrome-mv3, see ~/.config/chrome-debug/extensions).
const PORT = process.env.CHROME_DEBUG_PORT ?? '9222';
const EXT = 'chrome-extension://khbiflcjmbkdflllnfkcompiepmgipbo/';
const [cmd, a, b, c, d] = process.argv.slice(2);
const base = `http://127.0.0.1:${PORT}`;

async function tab(part) {
  const list = await (await fetch(`${base}/json/list`)).json();
  const t = list.find((x) => x.type === 'page' && x.url.includes(part));
  if (!t) throw new Error(`no tab with ${part}: ${list.filter((x) => x.type === 'page').map((x) => x.url).join(', ')}`);
  return t;
}

async function session(part) {
  const ws = new WebSocket((await tab(part)).webSocketDebuggerUrl);
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
  let n = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const r = JSON.parse(m.data);
    const w = waiting.get(r.id);
    if (w) (waiting.delete(r.id), r.error ? w.no(new Error(r.error.message)) : w.ok(r.result));
  };
  const send = (method, params = {}) => new Promise((ok, no) => (waiting.set(++n, { ok, no }), ws.send(JSON.stringify({ id: n, method, params }))));
  return { send, close: () => ws.close() };
}

if (cmd === 'open') {
  const r = await fetch(`${base}/json/new?${EXT}${a}`, { method: 'PUT' });
  console.log((await r.json()).url);
} else if (cmd === 'shot') {
  const s = await session(a);
  // A tab in the background is not painted: its screenshot never comes.
  await s.send('Page.bringToFront');
  const width = Number(c ?? 1400);
  await s.send('Emulation.setDeviceMetricsOverride', { width, height: 900, deviceScaleFactor: 1, mobile: false });
  let data;
  try {
    await new Promise((r) => setTimeout(r, 400));
    const full = d === 'full';
    const metrics = full ? await s.send('Page.getLayoutMetrics') : undefined;
    const clip = full ? { x: 0, y: 0, width, height: Math.ceil(metrics.cssContentSize.height), scale: 1 } : undefined;
    ({ data } = await s.send('Page.captureScreenshot', { format: 'png', ...(clip && { clip, captureBeyondViewport: true }) }));
  } finally {
    await s.send('Emulation.clearDeviceMetricsOverride');
  }
  (await import('node:fs')).writeFileSync(b, Buffer.from(data, 'base64'));
  console.log(b);
  s.close();
} else if (cmd === 'eval') {
  const s = await session(a);
  const r = await s.send('Runtime.evaluate', { expression: b, awaitPromise: true, returnByValue: true });
  console.log(JSON.stringify(r.result.value ?? r.exceptionDetails ?? r.result, null, 2));
  s.close();
} else if (cmd === 'load') {
  const ws = new WebSocket((await (await fetch(`${base}/json/version`)).json()).webSocketDebuggerUrl);
  await new Promise((ok, no) => ((ws.onopen = ok), (ws.onerror = no)));
  const dir = new URL('../.output/chrome-mv3', import.meta.url).pathname;
  ws.send(JSON.stringify({ id: 1, method: 'Extensions.loadUnpacked', params: { path: dir } }));
  const r = await new Promise((ok) => (ws.onmessage = (m) => ok(JSON.parse(m.data))));
  ws.close();
  if (r.error) throw new Error(r.error.message);
  console.log(r.result.id);
} else if (cmd === 'reload') {
  const s = await session(a);
  await s.send('Page.reload');
  s.close();
} else {
  console.error('open | shot | eval | reload | load: see the top of the file');
  process.exit(1);
}
