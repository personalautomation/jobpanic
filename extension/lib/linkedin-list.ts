// LinkedIn's job search (/jobs/search-results/) analysed ahead (the user's request, 2027-01-01): while the panel is open on
// it, every vacancy of the page is analysed, and its score is put on its card. The page holds the description of the open
// vacancy only, so the others' are read from LinkedIn's public page of each (without the user's login: nothing is clicked,
// and nothing is asked for in the user's name). LinkedIn refuses those after a dozen or so (429, for long): then, only once
// the user presses the button for it, each is opened in a background tab, with their login. Such an analysis stays off the dashboard until the user opens it in the panel.
import { scoreTone } from '../../shared/analysis.ts';
import { tr } from '../../shared/i18n.ts';
import { tooShort } from '../../shared/match.ts';
import { oneByOne } from '../../shared/once.ts';
import { messageOf } from '../../shared/problems.ts';
import { canonicalUrl, isLinkedIn } from '../../shared/urls.ts';
import { onDataChanged } from './changes.ts';
import { analyze, insteadOfBrowser, keepPage } from './companion.ts';
import { type CardScore, analyzeAhead, scoresOf, syncMemory } from './engine-client.ts';
import { type PageCapture, capturePage } from './extract.ts';
import { logProblem, withDetails } from './problems.ts';
import { loadSettings } from './settings.ts';

/** The page is looked at, and one vacancy begun, this often: LinkedIn answers 429 to faster reading. */
const STEP_MS = 3000;
/** Refused by LinkedIn (429): how long nothing is read; and how many times one vacancy is tried when the network fails. */
const REST_MS = 5 * 60_000;
const TRIES = 4;
/** Analysed at once: with the API from the browser; the companion's claude -p goes one by one. */
const AT_ONCE = 3;

export const isJobList = (url = ''): boolean => isLinkedIn(url) && /^\/jobs\/search-results(\/|$)/.test(new URL(url).pathname);
const jobUrl = (id: string) => `https://www.linkedin.com/jobs/view/${id}`;

export interface ListCard { id: string; /** Its text, line by line: the title, the company, the place (remote or not), the pay. */ lines: string[] }
interface CardMark { text: string; tone: string }

/** Runs inside the page: self-contained. Puts the marks on the cards (attributes drawn by CSS: LinkedIn's own elements are not touched), gives the cards. */
export function readCards(marks: Record<string, CardMark>): ListCard[] {
  const STYLE = 'jobpanic-list';
  if (!document.getElementById(STYLE)) {
    const style = document.createElement('style');
    style.id = STYLE;
    style.textContent = `
      [data-jobpanic] { position: relative; }
      [data-jobpanic]::after { content: attr(data-jobpanic); position: absolute; right: 12px; bottom: 10px; min-width: 30px; box-sizing: border-box; padding: 2px 7px;
        border-radius: 12px; background: #6e6e73; color: #fff; font: 600 13px/1.4 system-ui, 'Segoe UI', sans-serif; text-align: center; pointer-events: none; }
      [data-jobpanic-tone=yes]::after { background: #1a7f37; }
      [data-jobpanic-tone=maybe]::after { background: #b35c00; }
      [data-jobpanic-tone=no]::after { background: #c62828; }`;
    document.head.append(style);
  }
  const PREFIX = 'job-card-component-ref-';
  const out: ListCard[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(`[role="button"][componentkey^="${PREFIX}"]`)) {
    const id = el.getAttribute('componentkey')!.slice(PREFIX.length);
    if (!/^\d{6,}$/.test(id) || out.some((c) => c.id === id)) continue;
    const mark = marks[id];
    for (const [name, value] of [['data-jobpanic', mark?.text], ['data-jobpanic-tone', mark?.tone]] as const)
      if (!value) el.removeAttribute(name);
      else if (el.getAttribute(name) !== value) el.setAttribute(name, value);
    out.push({ id, lines: [...new Set((el.innerText ?? '').split('\n').map((l) => l.trim()).filter((l) => l && l !== '·'))] });
  }
  return out;
}

/** The vacancy on LinkedIn's public page; null when it is not there (a login asked for instead). Its page is not laid out, so the lines are broken here. */
export function publicVacancy(doc: Document, card: ListCard): PageCapture | null {
  const text = (sel: string) => doc.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const box = doc.querySelector('.show-more-less-html__markup');
  if (!box) return null;
  for (const el of box.querySelectorAll('br, p, li, ul, ol, div, h1, h2, h3, h4')) {
    if (el.matches('ul, ol')) el.before(doc.createTextNode('\n'));
    el.after(doc.createTextNode('\n'));
  }
  const description = (box.textContent ?? '').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  const criteria = [...doc.querySelectorAll('.description__job-criteria-item')].map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim());
  const header = [...new Set([...card.lines, text('.topcard__flavor--bullet'), text('.compensation__salary'), ...criteria])].filter(Boolean).join('\n');
  return { url: jobUrl(card.id), pageTitle: text('title'), title: text('.top-card-layout__title') || card.lines[0] || '', company: text('.topcard__org-name-link'), header, description, source: 'linkedin' };
}

/** LinkedIn lets nobody read for now (429, its own 999, or a login page instead of the vacancy). */
class Refused extends Error {}

/** The page as it came, to tune the reading by. Never in its way. */
const keep = (name: string, url: string, html = '') => void loadSettings().then((s) => html && keepPage(s, name, url, html));

async function readPublic(card: ListCard): Promise<PageCapture> {
  const r = await fetch(jobUrl(card.id), { credentials: 'omit', signal: AbortSignal.timeout(20_000) });
  const html = await r.text();
  keep(`${card.id} public ${r.status}`, r.url, html);
  if (r.status === 404 || r.status === 410) throw new Error(tr('Вакансии на LinkedIn уже нет.', 'The vacancy is no longer on LinkedIn.'));
  // A closed one: LinkedIn leads to a search or another vacancy instead. This one only, the others go on.
  if (r.ok && canonicalUrl(r.url) !== canonicalUrl(jobUrl(card.id)) && /^\/jobs\//.test(new URL(r.url).pathname)) throw new Error(tr('Вакансии на LinkedIn уже нет.', 'The vacancy is no longer on LinkedIn.'));
  const page = r.ok ? publicVacancy(new DOMParser().parseFromString(html, 'text/html'), card) : null;
  if (!page) throw new Refused(tr('LinkedIn не отдал страницу вакансии.', 'LinkedIn did not give the vacancy’s page.'));
  const short = tooShort(page);
  if (short) throw new Error(short);
  return page;
}

/** One tab at a time. */
const oneTab = oneByOne();

/** The vacancy's page opened in a background tab, as the user would, and closed once read (or with the panel); null: `halted` before its turn came. */
const readInTab = (card: ListCard, halted: () => boolean): Promise<PageCapture | null> =>
  oneTab(async () => {
    if (halted()) return null;
    const tab = await browser.tabs.create({ url: jobUrl(card.id), active: false });
    const close = () => void browser.tabs.remove(tab.id!).catch(() => {}); // closed by the user meanwhile
    addEventListener('pagehide', close);
    let html: string | undefined;
    let at = jobUrl(card.id);
    try {
      for (let t = 0; t < 20; t++) {
        await new Promise((r) => setTimeout(r, 1000));
        const now = await browser.tabs.get(tab.id!);
        if (now.status !== 'complete') continue;
        const page = (await browser.scripting.executeScript({ target: { tabId: tab.id! }, func: capturePage, args: [true] }))[0]?.result;
        html = page?.html;
        at = now.url ?? at;
        if (!page || page.source !== 'linkedin' || tooShort(page)) continue;
        return { ...page, html: undefined, url: jobUrl(card.id), title: page.title || card.lines[0] || '', company: page.company || card.lines[1] || '', header: [...new Set([...card.lines, ...page.header.split('\n')])].filter(Boolean).join('\n') };
      }
      throw new Error(tr('Не нашёл описание на странице вакансии.', 'No description found on the vacancy’s page.'));
    } finally {
      keep(`${card.id} tab`, at, html);
      removeEventListener('pagehide', close);
      close();
    }
  });

interface Job { card: ListCard; status: 'waiting' | 'working' | 'done' | 'failed' | 'applied'; score?: number; tries: number }
/** What the panel says: `resting`: LinkedIn refused its public pages, tried again by itself; `inTabs`: read in background tabs; `error`: why it stopped. */
export interface ListState { total: number; done: number; failed: number; applied: number; working: number; stopped: boolean; resting: boolean; inTabs: boolean; error?: string }
export interface ListRun { stop: () => void; resume: () => void; /** From now on in background tabs, with the user's login: only on their click. */ useTabs: () => void; close: () => void }

/** Follows the tab while it is on the search (its next pages too), until closed. `own`: the address the panel itself analyses. */
export function followList(tabId: number, own: () => string, tell: (s: ListState | null) => void): ListRun {
  const jobs = new Map<string, Job>();
  let shown: string[] = []; // the cards on the page now
  let closed = false;
  let stopped = false;
  let inTabs = false;
  let error: string | undefined;
  let restUntil = 0;
  let stepping = false;
  let logged = false;
  let kept = ''; // the search whose page was kept last, `empty`: how many times no card was found on it
  let empty = 0;

  const say = () => {
    if (closed) return;
    const list = shown.map((id) => jobs.get(id)!);
    const count = (s: Job['status']) => list.filter((j) => j.status === s).length;
    tell({ total: list.length, done: count('done'), failed: count('failed'), applied: count('applied'), working: count('working'), stopped, resting: Date.now() < restUntil, inTabs, error });
  };

  const halted = () => stopped || closed;

  /** Analysed before, or by the panel meanwhile (again, too: the newer score). */
  const known = async () => {
    const open = shown.filter((id) => jobs.get(id)!.status !== 'working');
    if (!open.length) return;
    const found = await scoresOf(open.map(jobUrl));
    for (const id of open) {
      const a = found[jobUrl(id)];
      if (a) Object.assign(jobs.get(id)!, { status: 'done', score: a.score });
    }
  };

  const work = async (job: Job) => {
    job.status = 'working';
    let page: PageCapture | null;
    try {
      page = await (inTabs ? readInTab(job.card, halted) : readPublic(job.card));
    } catch (e) {
      // Not the vacancy's fault: it waits for the next try, or for the user's button.
      if (e instanceof Refused) {
        if (!inTabs) restUntil = Date.now() + REST_MS;
        job.tries++; // the others first: it may be this one's page after all
        job.status = 'waiting';
        return;
      }
      job.status = ++job.tries < TRIES && e instanceof TypeError ? 'waiting' : 'failed'; // the network may be back later
      if (job.status === 'failed') void logProblem('list vacancy not read', withDetails(new Error('no text on its page'), { expected: true }), { site: 'linkedin.com' });
      return;
    }
    // Stopped while it was read: not paid for.
    if (!page || halted()) return void (job.status = 'waiting');
    try {
      const made = await analyzeAhead(page);
      if ('error' in made) throw withDetails(new Error(made.error), { logged: true });
      let answer: CardScore;
      if ('useCompanion' in made) {
        const r = await insteadOfBrowser(made.useCompanion || undefined, analyze(await loadSettings(), page, false, undefined, undefined, true));
        answer = { score: r.result.score?.value };
        void syncMemory(); // into the browser's memory: the panel then shows it at once
      } else answer = made;
      Object.assign(job, { status: 'done', score: answer.score });
    } catch (e) {
      // The key, the limit, the companion: the next ones would fail as well.
      job.status = 'failed';
      stopped = true;
      error = messageOf(e);
      void logProblem('list vacancy not analysed', e, { site: 'linkedin.com' });
    }
  };

  const step = async () => {
    if (stepping || closed) return;
    stepping = true;
    try {
      const url = (await browser.tabs.get(tabId)).url;
      if (!isJobList(url)) {
        shown = [];
        return void (closed || tell(null));
      }
      const marks = Object.fromEntries([...jobs].flatMap(([id, j]): [string, CardMark][] =>
        j.status === 'done' ? (j.score === undefined ? [] : [[id, { text: String(Math.round(j.score)), tone: scoreTone(j.score) }]])
          : j.status === 'working' ? [[id, { text: '…', tone: '' }]] : j.status === 'failed' ? [[id, { text: '?', tone: '' }]] : []));
      const cards = (await browser.scripting.executeScript({ target: { tabId }, func: readCards, args: [marks] }))[0]?.result ?? [];
      const fresh = cards.filter((c) => !jobs.has(c.id));
      for (const card of cards) {
        const j = jobs.get(card.id) ?? { card, status: 'waiting', tries: 0 };
        // "Applied" on the card, also since it was first seen: decided already, not paid for (in English only: another language's is analysed).
        if (j.status === 'waiting' && card.lines.includes('Applied')) j.status = 'applied';
        jobs.set(card.id, j);
      }
      shown = cards.map((c) => c.id);
      // The search itself, once for each: with its cards, or when none were found for a while (its markup changed?).
      const u = new URL(url!);
      u.searchParams.delete('currentJobId');
      empty = cards.length ? 0 : empty + 1;
      if (kept !== u.href && (cards.length || empty === 5)) {
        kept = u.href;
        const page = (await browser.scripting.executeScript({ target: { tabId }, func: capturePage, args: [true] }))[0]?.result;
        keep(`search ${cards.length} cards`, url!, page?.html);
      }
      if (fresh.length) await known();
      const working = [...jobs.values()].filter((j) => j.status === 'working').length;
      const s = await loadSettings();
      if (!stopped && !closed && Date.now() >= restUntil && working < (s.provider === 'api' && s.apiKey ? AT_ONCE : 1)) {
        const mine = canonicalUrl(own() || url!); // the panel just opened: it is about to analyse the open one
        const waiting = shown.filter((id) => jobs.get(id)!.status === 'waiting' && canonicalUrl(jobUrl(id)) !== mine);
        // The one open on the page first (the user reads it now), those refused before last.
        const open = (id: string) => Number(canonicalUrl(jobUrl(id)) === canonicalUrl(url!));
        const next = waiting.sort((a, b) => jobs.get(a)!.tries - jobs.get(b)!.tries || open(b) - open(a))[0];
        if (next) void work(jobs.get(next)!).finally(say);
      }
      say();
    } catch (e) {
      if (!logged) void logProblem('job list not read', e); // once: it is read again every few seconds
      logged = true;
    } finally {
      stepping = false;
    }
  };

  const timer = setInterval(() => void step(), STEP_MS);
  const unsubscribe = onDataChanged(() => void known().then(say).catch((e) => logProblem('list scores not read', e)), true);
  void step();
  const resume = () => {
    stopped = false;
    error = undefined;
    for (const j of jobs.values()) if (j.status === 'failed') Object.assign(j, { status: 'waiting', tries: 0 });
    void step();
  };
  return {
    stop: () => ((stopped = true), say()),
    resume,
    useTabs: () => {
      inTabs = true;
      restUntil = 0;
      resume();
    },
    close: () => ((closed = true), clearInterval(timer), unsubscribe()),
  };
}
