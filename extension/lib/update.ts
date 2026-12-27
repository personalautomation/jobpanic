// A new build of the extension taking the place of the one that runs, with as little lost as Chrome allows: the build waits
// beside it (companion/src/extension-update.ts), goes in when nothing is at work, and the pages open then come back.
import { request } from './companion.ts';
import { ON_PHONE } from './platform.ts';
import { loadSettings } from './settings.ts';
import { UNFINISHED, isBusy } from './unfinished.ts';
import { CODE } from './version.ts';

/** build.json (wxt.config.ts stamp): a build's hashes. */
export interface Build { buildId: string; background: string; pages: Record<string, string> }
/** `staged`: it waits beside the folder Chrome loads; else it is in the folder already (a zip unpacked over it). */
export interface Latest { build: Build; staged: boolean }

const ownBuild = async (): Promise<Build> => (await fetch(browser.runtime.getURL('/build.json' as '/sidepanel.html'), { cache: 'no-store' })).json();
const askThere = async <T>(path: string, build: string, timeoutMs = 15_000): Promise<T> => {
  const s = await loadSettings();
  return request<T>(s, path, { rootDir: s.rootDir, build }, undefined, timeoutMs, false);
};

const code = ({ background, pages }: Build) => JSON.stringify([background, pages]);

/**
 * The newest build there is; without the companion, the one in the folder. One that changed no page nor the background (only
 * a script put into sites, read from the disk each time) needs no reload: it goes in at once.
 */
export async function latestBuild(): Promise<Latest> {
  const own = await ownBuild();
  if (ON_PHONE) return { build: own, staged: false };
  const { next } = await askThere<{ next: Build | null }>('/extension/next', own.buildId).catch(() => ({ next: null }));
  if (!next) return { build: own, staged: false };
  if (code(next) !== code(own)) return { build: next, staged: true };
  await applyStaged();
  return { build: next, staged: false };
}

/** The waiting build into the folder Chrome loads. Throws when the companion is off: then all stays as it is. */
export const applyStaged = async (): Promise<void> => void (await askThere('/extension/apply', (await ownBuild()).buildId, 60_000));

const PLACE = 'placeBeforeUpdate';
interface Place { session: Record<string, unknown>; tabs: { id?: number; url: string; windowId: number; index: number; active: boolean; pinned: boolean }[] }

/** Reloads the extension. Chrome closes its pages and empties storage.session: both are kept for `restorePlace`. */
export async function reloadExtension(): Promise<void> {
  if (ON_PHONE) return browser.runtime.reload(); // the page alone
  const { [UNFINISHED]: _, ...session } = await browser.storage.session.get(null);
  const mine = browser.runtime.getURL('/' as '/sidepanel.html');
  const tabs = (await browser.tabs.query({}))
    .filter((t) => t.url?.startsWith(mine))
    .map(({ id, url, windowId, index, active, pinned }) => ({ id, url: url!, windowId, index, active, pinned }));
  await browser.storage.local.set({ [PLACE]: { session, tabs } satisfies Place });
  browser.runtime.reload();
}

/** At each start of the background: what `reloadExtension` left. A side panel cannot be opened again without a click. */
export async function restorePlace(): Promise<void> {
  const place = (await browser.storage.local.get(PLACE))[PLACE] as Place | undefined;
  if (!place) return;
  await browser.storage.local.remove(PLACE);
  await browser.storage.session.set(place.session);
  for (const { id, url, ...where } of place.tabs) {
    const still = id === undefined ? undefined : await browser.tabs.get(id).catch(() => undefined);
    if (still?.url === url) await browser.tabs.reload(id!);
    else await browser.tabs.create({ url, ...where }).catch(() => browser.tabs.create({ url, active: false })); // its window is gone
  }
}

const pagesOpen = async (): Promise<boolean> =>
  (await browser.runtime.getContexts({ contextTypes: ['TAB', 'SIDE_PANEL'] as never })).length > 0;

/** From the background's timer: a waiting build goes in when no page or panel is open and nothing is at work. True: reloading. */
export async function updateQuietly(): Promise<boolean> {
  const inUse = async () => (await pagesOpen()) || (await isBusy());
  if (await inUse()) return false;
  const { build, staged } = await latestBuild();
  if (!staged || (await inUse())) return false;
  await applyStaged();
  if (build.background === CODE) return false; // only pages changed: the next one opened is new
  await reloadExtension();
  return true;
}
