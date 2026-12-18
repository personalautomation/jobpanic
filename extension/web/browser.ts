// The extension's `browser.*` for its pages built as a website for the phone (docs/mobile.md; web/vite.config.ts puts
// `import { browser } from` this file into every module that uses it, as WXT does with its own). Only what the pages use:
// - storage: IndexedDB (kv.ts), its changes to the other pages of the app over a BroadcastChannel;
// - the background: there is none, the engine (lib/engine.ts) runs in the page that asks;
// - tabs: the one "tab" is the vacancy shared (vacancy-tab.ts); an address opened is a new browser tab, a page of the
//   app is opened in place (the phone's Back returns);
// - what the phone has no use for (the side panel, forms recorded in a tab, windows) does nothing, and webNavigation,
//   webRequest and alarms are undefined, which the extension's code already checks for an old manifest.
import './phone.css';
import { getAll, getMany, write } from './kv.ts';
import { patchFetch } from './proxy.ts';
import { VACANCY_TAB, navigate, runInVacancy, vacancyUrl } from './vacancy-tab.ts';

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
    const r = await fetch('/settings/saved');
    const saved = r.ok ? ((await r.json()) as Record<string, unknown>) : {};
    const own = ((await getMany('local', ['settings'])).settings ?? {}) as Record<string, unknown>;
    await write('local', { settings: { ...own, ...saved, companionUrl: location.origin } });
  } catch {} // the companion off: the settings kept here
})();

function area(name: 'local' | 'session') {
  return {
    async get(keys?: string | string[] | Record<string, unknown> | null) {
      await ready;
      if (keys == null) return getAll(name);
      if (typeof keys === 'string') return getMany(name, [keys]);
      if (Array.isArray(keys)) return getMany(name, keys);
      return { ...keys, ...(await getMany(name, Object.keys(keys))) };
    },
    async set(items: Record<string, unknown>) {
      await ready;
      const old = await write(name, items);
      const changes = Object.fromEntries(Object.entries(items).map(([k, v]) => [k, { oldValue: old[k], newValue: v }]));
      changed(name, changes);
      channel.postMessage({ storage: name, changes });
    },
    async remove(keys: string | string[]) {
      await ready;
      const list = typeof keys === 'string' ? [keys] : keys;
      const old = await write(name, Object.fromEntries(list.map((k) => [k, undefined])));
      const changes = Object.fromEntries(list.filter((k) => old[k] !== undefined).map((k) => [k, { oldValue: old[k] }]));
      changed(name, changes);
      channel.postMessage({ storage: name, changes });
    },
    async clear() {
      await this.remove(Object.keys(await getAll(name)));
    },
    onChanged: areaChanged[name],
  };
}

/** A page of the app (dashboard.html, vacancy.html…), at /app/. */
const getURL = (p: string) => `/app${p.startsWith('/') ? '' : '/'}${p}`;
const ownPage = (url: string) => new URL(url, location.href).origin === location.origin;

/** A connection inside the page: what one end posts, the other's listeners get. */
function portPair(name: string) {
  const make = () => ({ name, onMessage: event<[any]>(), onDisconnect: event<[]>(), other: undefined as any, postMessage(m: unknown) { queueMicrotask(() => this.other.onMessage.fire(m)); }, disconnect() { this.other.onDisconnect.fire(); } });
  const a = make();
  const b = make();
  a.other = b;
  b.other = a;
  return [a, b] as const;
}

const vacancyTab = () => ({ id: VACANCY_TAB, url: vacancyUrl(), status: 'complete', title: '', windowId: 1, active: true, index: 0 });
const tabUpdated = event<[number, Record<string, unknown>, ReturnType<typeof vacancyTab>]>();

export const browser: any = {
  web: true,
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
      const [page, engine] = portPair(name);
      if (name === 'chat') void ready.then(() => import('../lib/engine.ts')).then(({ serveChat }) => serveChat(engine));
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
    async create({ url }: { url: string }) {
      if (ownPage(url)) location.href = url;
      else window.open(url, '_blank', 'noopener');
      return { id: 2, url };
    },
    async get(id: number) {
      if (id === VACANCY_TAB) return vacancyTab();
      throw new Error(`No tab with id: ${id}.`);
    },
    async query() {
      return [vacancyTab()];
    },
    async getCurrent() {
      return { id: 0, url: location.href, windowId: 1 };
    },
    async update(id: number, { url }: { url?: string; active?: boolean }) {
      if (id !== VACANCY_TAB || !url) return vacancyTab();
      navigate(url);
      queueMicrotask(() => tabUpdated.fire(VACANCY_TAB, { status: 'complete', url }, vacancyTab()));
      return vacancyTab();
    },
    async remove() {},
    connect() {
      throw new Error('no tabs on the phone');
    },
    onUpdated: tabUpdated,
    onRemoved: event(),
  },
  scripting: {
    async executeScript({ target, func, args }: { target: { tabId: number }; func?: (...a: any[]) => unknown; args?: unknown[] }) {
      if (target.tabId !== VACANCY_TAB || !func) return [];
      return [{ result: await runInVacancy(func, args), frameId: 0 }];
    },
  },
  sidePanel: { setOptions: async () => {}, open: async () => {} },
  windows: { update: async () => {}, create: async () => ({ id: 2, tabs: [{ id: 2 }] }), remove: async () => {} },
};

// What the background does at its start: errors into the log of problems, its entries sent, the memory synced.
void ready.then(async () => {
  const [{ handle }, { onProblems, logProblem }] = await Promise.all([import('../lib/engine.ts'), import('../lib/problems.ts')]);
  onProblems(() => void handle({ op: 'problems' }));
  handle({ op: 'sync' }).catch((e) => logProblem('memory not synced', e));
});
