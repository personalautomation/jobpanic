// What became of a vacancy analysed (lib/decision.ts): asked in the panel and on the vacancy's page opened again, until answered.
import type { Companies } from '../../shared/company.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { canonicalUrl, namesOneJob } from '../../shared/urls.ts';
import { decided as isDone, holdTab, releaseTab } from './decision.ts';
import { useDataTick } from './changes.ts';
import { setOutcome } from './duplicates.ts';
import { OUTCOME } from './stage.ts';
import { dashboard, history, setMark, storeApplication } from './engine-client.ts';
import { type Application, addAddress } from './companion.ts';
import { loadSettings } from './settings.ts';
import { useAction } from './action.ts';
import { backAfterSent } from './hirify-back.ts';
import { logProblem } from './problems.ts';
import { JoinVacancy } from './JoinVacancy.tsx';
import type { Likely } from './likely.ts';

/** What an outcome is kept by: the analyses' ids and only the addresses of one vacancy (a list's would mark every vacancy on it). */
const outcomeKeys = (ids: string[], urls: string[]) => [...ids, ...urls.filter(namesOneJob).map(canonicalUrl)].filter(Boolean);

/**
 * Holds the tab while the vacancy has no outcome and "later" was not pressed. `tabId`: the tab held (the panel's; for one
 * of our pages its own, found here); `site`: the tab shows the vacancy's site (the guard goes into the page), else our
 * page, which asks "Leave site?" itself. `active`: there is something to hold (an analysis shown); when not, the tab is
 * let go. `urls`: the vacancy's pages, by which the browser's marks are kept too. `known`: the caller knows it is decided
 * (the application it shows was sent), whatever the browser's copy says yet. `changed`: anything that may decide it.
 */
export function useHold({ ids, urls = [], reopen, tabId, site, active, known, changed }: {
  ids: string[];
  urls?: string[];
  reopen: string;
  tabId?: number;
  site: boolean;
  active: boolean;
  known?: boolean;
  changed?: unknown;
}) {
  const [done, setDone] = useState<boolean | null>(null);
  const [later, setLater] = useState(false);
  const [tick, setTick] = useState(0);
  const key = ids.join(' ');
  // "Later" holds for this vacancy: another analysis (no id in common; a clientId is joined by its session id) asks again.
  const shown = useRef<string[]>([]);
  useEffect(() => {
    if (!ids.some((id) => shown.current.includes(id))) setLater(false);
    shown.current = ids;
  }, [key]);
  // Decided elsewhere (the dashboard, another page): seen too, also while this tab is hidden: closed from the tab strip, it must not ask.
  const dataTick = useDataTick(true);
  const keys = outcomeKeys(ids, urls);
  useEffect(() => {
    let gone = false;
    void (async () => {
      try {
        const tab = tabId ?? (await browser.tabs.getCurrent())?.id;
        if (!active || !ids.length) {
          setDone(null);
          if (tab !== undefined) await releaseTab(tab, site);
          return;
        }
        const yes = !!known || (await isDone(await dashboard(false), { ids, keys }));
        if (gone) return;
        setDone(yes);
        if (tab === undefined) return;
        if (yes || later) await releaseTab(tab, site);
        else await holdTab(tab, { ids, keys, reopen }, site);
      } catch (e) {
        void logProblem('vacancy outcome not checked', e);
      }
    })();
    return () => void (gone = true);
  }, [key, keys.join(' '), active, known, later, tick, dataTick, changed, tabId, site, reopen]);
  // Our own page: "Leave site?" while it is held.
  const held = active && done === false && !later;
  useEffect(() => {
    if (site || !held) return;
    const stop = (e: BeforeUnloadEvent) => (e.preventDefault(), (e.returnValue = ''));
    addEventListener('beforeunload', stop);
    return () => removeEventListener('beforeunload', stop);
  }, [site, held]);
  // Let go: decided, or "later" (also after a join) — not while it is still being checked.
  const free = active && done !== null && !held;
  return { held, free, later: () => setLater(true), recheck: useCallback(() => setTick((t) => t + 1), []) };
}

/** The page shown becomes one of the addresses of the vacancy analysed before; its application (null: no folder), stored in the browser's copy too. */
export async function linkRepeat(id: string, url: string): Promise<Application | null> {
  const { application } = await addAddress(await loadSettings(), id, url);
  if (application) await storeApplication(application);
  return application;
}

/**
 * "Дубль" of a repeat found by its text on another page (lib/likely.ts linkedByDuplicate; the user's decision, 2026-12-07):
 * the vacancy analysed before gets the outcome, and the page shown becomes one of its folder's addresses. Not for one sent
 * already: the outcome would close its application (`linkRepeat` alone; the user's decision, 2027-01-02). Returns its
 * application, stored in the browser's copy too; null: not linked (no folder, no companion, or it failed).
 */
export async function duplicateOfRepeat(keys: string[], id: string, url: string, online: boolean): Promise<Application | null> {
  await setOutcome(keys, 'duplicate', true);
  // Needs the companion: without it only the outcome is kept (not queued, P-5).
  if (!online) return null;
  // The outcome is set: a failed link is its own problem, not a failed "Дубль".
  return linkRepeat(id, url).catch((e) => (void logProblem('repeat address not linked', e), null));
}

/** The outcomes, while it is held. `urls`: the vacancy's pages, by which the browser's marks are kept too. */
export function DecisionBar({ id, ids, urls, names, online, canSend = true, onApp, hold, repeat, likely }: {
  id: string;
  ids: string[];
  urls: string[];
  names: Companies;
  /** The companion answers: "the same as…" needs it. */
  online: boolean;
  /** The sent mark may be set here: in the panel, once the companion has the analysis, or while it is off. */
  canSend?: boolean;
  onApp: (a: Application | null) => void;
  hold: ReturnType<typeof useHold>;
  /** A repeat from another page is shown: "Дубль" links its address (`urls[0]`) to that vacancy (lib/likely.ts linkedByDuplicate). */
  repeat?: boolean;
  /** The user's likely next step (lib/likely.ts): its button pulses. */
  likely?: Likely | null;
}) {
  const { busy, error, run: act } = useAction(id);
  if (!hold.held) return null;
  const keys = outcomeKeys(ids, urls);
  const run = (failed: string, job: () => Promise<void>) => () => act(failed, async () => (await job(), hold.recheck()));
  return (
    <div className="banner warn decision">
      <div>
        <b>{tr('Что с вакансией?', 'What became of it?')}</b>{' '}
        <span className="note">{tr('без ответа вкладка откроется снова', 'without an answer the tab opens again')}</span>
      </div>
      <div className="outcomes">
        {canSend && <button disabled={busy} title={tr('Отклик отправлен', 'Application sent')} onClick={run('sent mark not set', async () => (onApp(await setMark(id, 'applied', true, !online || (await history(false)).waiting > 0)), void backAfterSent()))}>
          📨 {tr('Отправлен', 'Sent')}
        </button>}
        {(['notMine', 'duplicate', 'gone', 'broken'] as const).map((kind) => {
          // The link needs the companion; without it the outcome alone, as the plain button sets it.
          const link = kind === 'duplicate' && repeat && online;
          return (
            <button
              key={kind}
              className={likely === kind ? 'pulse' : undefined}
              disabled={busy}
              title={link ? tr('Та же вакансия, что анализировали раньше: связать эту страницу с ней и пометить дублем', 'The same vacancy as analysed before: link this page to it and mark it a duplicate') : OUTCOME[kind].hint()}
              onClick={
                link
                  ? run('repeat not marked a duplicate', async () => void (await duplicateOfRepeat(keys, id, urls[0]!, online).then((a) => a && onApp(a))))
                  : run(`outcome ${kind} not set`, () => setOutcome(keys, kind, true))
              }
            >
              {OUTCOME[kind].icon} {OUTCOME[kind].label()}
            </button>
          );
        })}
        <button disabled={busy} title={tr('Решу потом: в следующий раз спросит снова', 'Decide later: asked again next time')} onClick={hold.later}>⏸ {tr('Позже', 'Later')}</button>
        {online && <JoinVacancy id={id} ids={ids} names={names} short onJoined={async (a) => (await storeApplication(a), onApp(a), hold.later())} />}
      </div>
      {error && <div className="small">{error}</div>}
    </div>
  );
}
