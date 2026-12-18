// The extension's `browser.*` for its pages built as a website for the phone (docs/mobile.md; web/vite.config.ts puts
// `import { browser } from` this file into every module that uses it, as WXT does with its own). Only what the pages use:
// - storage: IndexedDB (kv.ts), its changes to the other pages of the app over a BroadcastChannel;
// - the background: there is none, the engine (lib/engine.ts) runs in the page that asks;
// - tabs (tabs.ts): tab 1 is the vacancy shared, the panel's; one opened in the background is a page in a hidden frame;
//   an address opened in front is a new browser tab, a page of the app is opened in place (the phone's Back returns);
// - what the phone has no use for (the side panel, forms recorded in a tab, windows) does nothing; webRequest and alarms
//   are undefined, which the extension's code checks for an old manifest (forms.ts checks ON_PHONE too).
import { OWN_PAGE } from '../lib/platform.ts';
import './phone.css';
import * as kv from './kv.ts';
import { patchFetch } from './proxy.ts';
import { VACANCY_TAB, close, navigate, openInBackground, ownPage, panelFor, runIn, tabInfo } from './tabs.ts';

type Listener<A extends unknown[]> = (...a: A) => unknown;
function event<A extends unknown[]>() {
  const listeners = new Set<Listener<A>>();
  return {
    addListener: (f: Listener<A>) => void listeners.add(f),
    removeListener: (f: Listener<A>) => void listeners.delete(f),
    hasListener: (f: Listener<A>) => listeners.has(f),
    fire: (...a: A) => [...listeners].map((f) => f(...a)),
  };
}

const channel = new BroadcastChannel('jobpanic-web');
type Change = { oldValue?: unknown; newValue?: unknown };
const storageChanged = event<[Record<string, Change>, string]>();
const areaChanged = { local: event<[Record<string, Change>]>(), session: event<[Record<string, Change>]>() };
const messages = event<[unknown, { id: string }, (r?: unknown) => void]>();

function changed(area: 'local' | 'session', changes: Record<string, Change>) {
  storageChanged.fire(changes, area);
  areaChanged[area].fire(changes);
}
channel.onmessage = (e) => {
  const m = e.data as { storage?: 'local' | 'session'; changes?: Record<string, Change>; message?: unknown };
  if (m.storage && m.changes) changed(m.storage, m.changes);
  if ('message' in m) messages.fire(m.message, { id: 'web' }, () => {});
};

/** The settings: the companion's copy (keys included) is the truth, this page's address the companion's. */
const ready: Promise<void> = (async () => {
  patchFetch();
  try {
    const [r, kept] = await Promise.all([fetch('/settings/saved'), kv.getMany('local', ['settings'])]);
    const saved = r.ok ? ((await r.json()) as Record<string, unknown>) : {};
    const own = (kept.settings ?? {}) as Record<string, unknown>;
    await kv.write('local', { settings: { ...own, ...saved, companionUrl: location.origin } });
  } catch {} // the companion off: the settings kept here
})();

/** Writes on their way: a page of the app opened in place waits for them (it would cut them off). */
const writing = new Set<Promise<unknown>>();
const tracked = <T>(p: Promise<T>): Promise<T> => {
  writing.add(p);
  void p.finally(() => writing.delete(p)).catch(() => {});
  return p;
};

/**
 * Chrome keeps `storage.session` until it is closed, by tab: here the page's sessionStorage, kept while the phone's tab
 * is (its pages opened in place share it), never seen by another tab.
 */
const sessionKv: Pick<typeof kv, 'getAll' | 'getMany' | 'write'> = {
  getAll: async () => Object.fromEntries(Object.keys(sessionStorage).map((k) => [k, JSON.parse(sessionStorage.getItem(k)!)])),
  getMany: async (_a, keys) => Object.fromEntries(keys.flatMap((k) => (sessionStorage.getItem(k) === null ? [] : [[k, JSON.parse(sessionStorage.getItem(k)!)]]))),
  async write(_a, items) {
    const old = await sessionKv.getMany('session', Object.keys(items));
    for (const [k, v] of Object.entries(items)) v === undefined ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v));
    return old;
  },
};

function area(name: 'local' | 'session') {
  const { getAll, getMany, write } = name === 'local' ? kv : sessionKv;
  return {
    async get(keys?: string | string[] | Record<string, unknown> | null) {
      await ready;
      if (keys == null) return getAll(name);
      if (typeof keys === 'string') return getMany(name, [keys]);
      if (Array.isArray(keys)) return getMany(name, keys);
      return { ...keys, ...(await getMany(name, Object.keys(keys))) };
    },
    set: (items: Record<string, unknown>) => tracked(setItems(items)),
    remove: (keys: string | string[]) => tracked(removeItems(keys)),
    async clear() {
      await removeItems(Object.keys(await getAll(name)));
    },
    onChanged: areaChanged[name],
  };
  async function setItems(items: Record<string, unknown>) {
    await ready;
    const old = await write(name, items);
    const changes = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { oldValue: old[k], newValue: v }]));
    notify(changes);
  }
  async function removeItems(keys: string | string[]) {
    await ready;
    const list = typeof keys === 'string' ? [keys] : keys;
    const old = await write(name, Object.fromEntries(list.map((k) => [k, undefined])));
    const changes = Object.fromEntries(list.filter((k) => old[k] !== undefined).map((k) => [k, { oldValue: old[k] }]));
    notify(changes);
  }
  function notify(changes: Record<string, Change>) {
    changed(name, changes);
    if (name === 'local') channel.postMessage({ storage: name, changes });
  }
}

/** A page of the app (dashboard.html, vacancy.html…), at /app/. */
const getURL = (p: string) => `${location.origin}/app${p.startsWith('/') ? '' : '/'}${p}`;

/** A connection inside the page: what one end posts, the other's listeners get once `open` (the engine is loaded). */
function portPair(name: string, open: Promise<unknown>) {
  const make = () => ({ name, onMessage: event<[any]>(), onDisconnect: event<[]>(), other: undefined as any, postMessage(m: unknown) { void open.then(() => this.other.onMessage.fire(m)); }, disconnect() { void open.then(() => this.other.onDisconnect.fire()); } });
  const a = make();
  const b = make();
  a.other = b;
  b.other = a;
  return [a, b] as const;
}

const tabUpdated = event<[number, Record<string, unknown>, ReturnType<typeof tabInfo>]>();
const committed = event<[{ tabId: number; frameId: number; url: string }]>();
/** A tab's page came: as Chrome says it, its address committed and the tab complete. */
const loaded = (tabId: number, url: string) => {
  committed.fire({ tabId, frameId: 0, url });
  tabUpdated.fire(tabId, { status: 'complete', url }, tabInfo(tabId));
};
/** The waiting page of a Hirify original (lib/source.ts openOriginalTab) is a tab with a panel: here the panel on it. */
const panelOn = (url: string) => (url.startsWith(getURL('/waiting.html')) ? panelFor(url) : url);

/** What asks "Leave site?" now (lib/DecisionBar.tsx holds an undecided vacancy so). */
const asking = new Set<unknown>();
{
  const add = window.addEventListener.bind(window);
  const remove = window.removeEventListener.bind(window);
  window.addEventListener = ((type: string, f: unknown, o?: unknown) => (type === 'beforeunload' && asking.add(f), add(type, f as never, o as never))) as typeof add;
  window.removeEventListener = ((type: string, f: unknown, o?: unknown) => (type === 'beforeunload' && asking.delete(f), remove(type, f as never, o as never))) as typeof remove;
}

/**
 * Another page of the app, once the writes on their way are done: in place (the phone's Back returns), or, when this
 * page would ask "Leave site?", in a tab of its own, as the laptop opens it (`storage.session`, sessionStorage, goes along).
 */
async function leaveFor(url: string): Promise<void> {
  await Promise.allSettled([...writing]);
  // A window the phone refused (the tap's activation spent on the writes): in place, asking after all.
  if (!asking.size || !window.open(url, '_blank')) location.href = url;
}

export const browser: any = {
  storage: { local: area('local'), session: area('session'), onChanged: storageChanged },
  runtime: {
    id: 'web',
    getURL,
    lastError: undefined,
    async sendMessage(m: { type?: string; build?: string; request?: { op: string } }) {
      if (m?.type !== 'engine') return void channel.postMessage({ message: m });
      await ready;
      // Paid calls go to the companion, which finishes them whatever the phone does meanwhile (a page left for another
      // app may be stopped): the engine is told the API refused the browser, so the page asks the companion.
      if (m.request?.op === 'analyze' || m.request?.op === 'web') return { build: m.build, ok: { useCompanion: '' } };
      const { handle } = await import('../lib/engine.ts');
      const { messageOf } = await import('../../shared/problems.ts');
      return handle(m.request as never).then(
        (ok) => ({ build: m.build, ok }),
        (e) => ({ build: m.build, failed: messageOf(e) }),
      );
    },
    onMessage: messages,
    connect({ name }: { name: string }) {
      const serving = ready.then(() => import('../lib/engine.ts'));
      const [page, engine] = portPair(name, serving);
      if (name === 'chat') void serving.then(({ serveChat }) => serveChat(engine));
      return page;
    },
    onConnect: event(),
    onInstalled: event(),
    onStartup: event(),
    reload: () => location.reload(),
    openOptionsPage: async () => void (location.href = getURL('/options.html')),
    getPlatformInfo: async () => ({ os: 'android' }),
  },
  tabs: {
    async create({ url, active }: { url: string; active?: boolean }) {
      if (ownPage(url)) {
        // The page may show it itself (the Hirify window's tab «Отклик», docs/mobile.md): it cancels the event.
        if (!window.dispatchEvent(new CustomEvent(OWN_PAGE, { detail: panelOn(url), cancelable: true }))) return { id: 0, url, windowId: 1 };
        await leaveFor(panelOn(url));
        return { id: 0, url, windowId: 1 };
      }
      if (active === false) return tabInfo(openInBackground(url, loaded));
      window.open(url, '_blank', 'noopener');
      return { id: -1, url, windowId: 1 };
    },
    async get(id: number) {
      const tab = tabInfo(id);
      if (!tab) throw new Error(`No tab with id: ${id}.`);
      return tab;
    },
    async query() {
      return [tabInfo(VACANCY_TAB)];
    },
    async getCurrent() {
      return { id: 0, url: location.href, windowId: 1 };
    },
    async update(id: number, { url, active }: { url?: string; active?: boolean }) {
      if (url) navigate(id, url, loaded);
      // Brought to the front with its panel (the original posting found, lib/source.ts openSourceTab): the panel on it in
      // place, under the tab's own id, so that what it was opened from (`openedFrom:<id>`) is found as in Chrome.
      else if (active && id !== VACANCY_TAB && tabInfo(id)) await leaveFor(panelFor(tabInfo(id)!.url, { tabId: id }));
      return tabInfo(id);
    },
    async remove(id: number) {
      close(id);
    },
    connect() {
      throw new Error('no tabs on the phone');
    },
    onUpdated: tabUpdated,
    onRemoved: event(),
  },
  scripting: {
    async executeScript({ target, func, args }: { target: { tabId: number }; func?: (...a: any[]) => unknown; args?: unknown[] }) {
      return func ? [{ result: await runIn(target.tabId, func, args), frameId: 0 }] : [];
    },
  },
  webNavigation: { onCommitted: committed, onDOMContentLoaded: event() },
  sidePanel: { setOptions: async () => {}, open: async () => {} },
  // A window of its own (lib/ApplicationInfo.tsx) is the page itself on the phone.
  windows: { update: async () => {}, create: ({ url }: { url: string }) => browser.tabs.create({ url }), remove: async () => {} },
};

// What the background does at its start: errors into the log of problems, its entries sent, the memory synced.
void ready.then(async () => {
  const [{ handle }, { onProblems, logProblem }] = await Promise.all([import('../lib/engine.ts'), import('../lib/problems.ts')]);
  onProblems(() => void handle({ op: 'problems' }));
  handle({ op: 'sync' }).catch((e) => logProblem('memory not synced', e));
});
