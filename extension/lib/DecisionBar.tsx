// What became of a vacancy analysed (lib/decision.ts): asked in the panel and on the vacancy's page opened again, until answered.
import { useCallback, useEffect, useRef, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { canonicalUrl, namesOneJob } from '../../shared/urls.ts';
import type { Application } from './companion.ts';
import { decided as isDone, holdTab, releaseTab } from './decision.ts';
import { USER_MARKS, setOutcome } from './duplicates.ts';
import { dashboard, history, setMark, storeApplication } from './engine-client.ts';
import { useAction } from './action.ts';
import { logProblem } from './problems.ts';
import { JoinVacancy } from './JoinVacancy.tsx';

/** Counts the changes of the user's marks, wherever they are set: a dependency that reads them again. */
export function useMarksTick(): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    const on = (changes: Record<string, unknown>, area: string) => area === 'local' && USER_MARKS.some((k) => k in changes) && setN((x) => x + 1);
    browser.storage.onChanged.addListener(on);
    return () => browser.storage.onChanged.removeListener(on);
  }, []);
  return n;
}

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
  // A mark set elsewhere (the dashboard, another page) is seen too.
  const marksTick = useMarksTick();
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
  }, [key, keys.join(' '), active, known, later, tick, marksTick, changed, tabId, site, reopen]);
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

/** The outcomes, while it is held. `urls`: the vacancy's pages, by which the browser's marks are kept too. */
export function DecisionBar({ id, ids, urls, company, online, canSend = true, onApp, hold }: {
  id: string;
  ids: string[];
  urls: string[];
  company: string;
  /** The companion answers: "the same as…" needs it. */
  online: boolean;
  /** The sent mark may be set here: in the panel, once the companion has the analysis, or while it is off. */
  canSend?: boolean;
  onApp: (a: Application | null) => void;
  hold: ReturnType<typeof useHold>;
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
        {canSend && <button disabled={busy} title={tr('Отклик отправлен', 'Application sent')} onClick={run('sent mark not set', async () => onApp(await setMark(id, 'applied', true, !online || (await history(false)).waiting > 0)))}>
          📨 {tr('Отправлен', 'Sent')}
        </button>}
        <button disabled={busy} title={tr('Не подходит', 'Not a fit')} onClick={run('not mine not set', () => setOutcome(keys, 'notMine', true))}>✕ {tr('Не моё', 'Not mine')}</button>
        <button disabled={busy} title={tr('Подходит, но уже подавался', 'It fits, but you applied before')} onClick={run('duplicate not set', () => setOutcome(keys, 'duplicate', true))}>⧉ {tr('Дубль', 'Duplicate')}</button>
        <button disabled={busy} title={tr('Вакансия закрыта, откликнуться нельзя', 'The vacancy is closed, no application possible')} onClick={run('taken down not set', () => setOutcome(keys, 'gone', true))}>🪦 {tr('Снята', 'Taken down')}</button>
        <button disabled={busy} title={tr('Решу потом: в следующий раз спросит снова', 'Decide later: asked again next time')} onClick={hold.later}>⏸ {tr('Позже', 'Later')}</button>
        {online && <JoinVacancy id={id} ids={ids} company={company} short onJoined={async (a) => (await storeApplication(a), onApp(a), hold.later())} />}
      </div>
      {error && <div className="small">{error}</div>}
    </div>
  );
}
