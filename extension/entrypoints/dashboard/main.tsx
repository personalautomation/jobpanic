import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { shortQuestion, templateLabel } from '../../../shared/analysis.ts';
import { locale, tr } from '../../../shared/i18n.ts';
import { type MailQuestions, mailKindLabel } from '../../../shared/mail.ts';
import { sameCompany } from '../../../shared/company.ts';
import { hostOf, isAtsHost } from '../../../shared/urls.ts';
import { fmtDate, statusLabel, vacancyPage } from '../../lib/ApplicationInfo.tsx';
import { messageOf, useAction } from '../../lib/action.ts';
import { BuildBadge } from '../../lib/BuildBadge.tsx';
import { type Application, deleteVacancy, hirifyQueue, mailOffers, mailQuestions, openFolder, prepareCv, setTitle } from '../../lib/companion.ts';
import { CopyForClaude } from '../../lib/CopyForClaude.tsx';
import { type Focus, QUIET_DAYS, type Phase, type Resolution, type Turn, type Share, type Todo, type Vacancy, decidedPages, funnel, isDecided, sentByDay, shares, vacancies } from '../../lib/dashboard.ts';
import { type Dashboard, OldBackground, dashboard, setMark, storeApplication } from '../../lib/engine-client.ts';
import { MarkButton } from '../../lib/MarkButton.tsx';
import { sumCosts, usd } from '../../../shared/price.ts';
import type { Mark } from '../../../shared/marks.ts';
import { useLang } from '../../lib/lang.ts';
import { Mail, Question } from '../../lib/Mail.tsx';
import { mount } from '../../lib/mount.tsx';
import { logProblem } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';
import { SettingsForm } from '../../lib/SettingsForm.tsx';
import { loadDecisions, mailItem, settled, undecided } from '../../lib/hirify-queue.ts';
import { userMarks } from '../../lib/duplicates.ts';
import { moveToFolders } from '../../lib/outcome.ts';
import { phaseLabel, reachedLabel, resolutionLabel, stepDetail, turnLabel } from '../../lib/stage.ts';
import { StateBadge } from '../../lib/vacancy-state.tsx';
import { Audit } from './Audit.tsx';
import { ManualForm } from './ManualForm.tsx';

/** In progress, where they are now; then how the others ended. */
/** The chips of the open ones (the user's decision, 2026-12-07): whose move it is; the phase only of those only analysed. How far each got is the funnel's. */
const TURNS: Turn[] = ['me', 'both', 'meeting', 'them'];
const PHASES: Phase[] = ['fits', 'unfit'];
const RESOLUTIONS: Resolution[] = ['offer', 'rejected', 'withdrawn', 'gone', 'duplicate', 'notMine'];
const TODOS: Todo[] = ['meeting', 'reply', 'draft', 'mine', 'quiet', 'fits'];

/** A tab of its own (the user's decision, 2026-12-02): the originals it opens go next to it, in the same window. */
const openHirifyQueue = () => void browser.tabs.create({ url: browser.runtime.getURL('/hirify.html') });

const todoText = (t: Todo): { label: string; hint: string } =>
  ({
    meeting: { label: tr('Собес впереди', 'Interview ahead'), hint: tr('Письма называют время собеса или последний день, чтобы его пройти, и оно ещё не прошло', 'The letters name the time of an interview, or the last day to do one, and it has not passed') },
    reply: {
      label: tr('Ответить на письмо', 'Answer a letter'),
      hint: tr('Последнее сохранённое письмо ждёт от вас шага (ответа, выбора времени, задания), вашего ответа после него нет. Если отвечать не нужно, добавьте заметку к вакансии, и она уйдёт из этого списка.', 'The last saved letter waits for a step of yours (an answer, a time, a task), and there is no answer of yours after it. When none is needed, add a note to the vacancy, and it leaves this list.'),
    },
    mine: { label: tr('Ждут меня', 'Waiting for me'), hint: tr('Вы отметили, что ход за вами', 'You marked that the move is yours') },
    draft: { label: tr('Дослать отклик', 'Send the application'), hint: tr('Папка или резюме готовы, отклик не отмечен отправленным', 'The folder or the resume is ready, the application is not marked as sent') },
    quiet: { label: tr(`Молчат ${QUIET_DAYS}+ дней`, `Silent for ${QUIET_DAYS}+ days`), hint: tr('С отклика или последнего письма прошло столько дней: можно напомнить о себе', 'So many days since the application or the last letter: a reminder may help') },
    fits: { label: tr('Подходят, отклика нет', 'Fit, no application'), hint: tr('Прошли все фильтры, но папки отклика нет', 'Passed every filter, but there is no application folder') },
  })[t];

const focusLabel = (f: Focus): string => ({ ai: 'AI', dwh: 'DWH/BI', pharma: tr('фарма', 'pharma'), finance: tr('крипто/банки', 'crypto/banking') })[f];

const siteLabel = (site: string): string =>
  !site ? tr('неизвестно', 'unknown')
  : site === 'linkedin.com' ? 'LinkedIn'
  : isAtsHost(`https://${site}`) ? tr('ATS (Greenhouse, Ashby…)', 'ATS (Greenhouse, Ashby…)')
  : tr('другие сайты', 'other sites');

const lastLabel = ({ what, mine }: Vacancy['last']): string => {
  if (mine) return `✉ ${tr('ваше письмо', 'your letter')}`;
  switch (what) {
    case 'analysis': return `🔎 ${tr('анализ', 'analysis')}`;
    case 'folder': return `📁 ${tr('создана папка', 'folder created')}`;
    case 'note': return `📝 ${tr('заметка', 'note')}`;
    case 'ready': return `📄 ${statusLabel('ready')}`;
    case 'applied': return `📨 ${statusLabel('applied')}`;
    default: return mailKindLabel(what);
  }
};

/** What the numbers count, and the list shows after a click on one. */
type Filter = 'all' | 'mine' | 'sent' | 'received' | 'answered' | 'interviewed' | 'refused' | 'offer' | `phase:${Phase}` | `turn:${Turn}` | `res:${Resolution}` | `todo:${Todo}`;

function matches(v: Vacancy, f: Filter): boolean {
  if (f.startsWith('phase:')) return !v.resolution && !v.turn && v.phase === f.slice(6);
  if (f.startsWith('turn:')) return !v.resolution && v.turn === f.slice(5);
  if (f.startsWith('res:')) return v.resolution === f.slice(4);
  if (f.startsWith('todo:')) return v.todo === f.slice(5);
  return { all: true, mine: !isDecided(v) /* also one that failed a filter but has no answer yet: it is asked about */ || v.sent, sent: v.sent, received: v.received, answered: v.answered, interviewed: !v.resolution && v.turn === 'meeting', refused: v.resolution === 'rejected', offer: v.resolution === 'offer' }[f as 'all'] ?? true;
}

type Sort = 'recent' | 'waiting' | 'applied' | 'company' | 'cost';

const ORDER: Record<Sort, (a: Vacancy, b: Vacancy) => number> = {
  recent: (a, b) => b.last.at.localeCompare(a.last.at),
  waiting: (a, b) => (b.waitingDays ?? -1) - (a.waitingDays ?? -1) || (a.appliedAt ?? '9').localeCompare(b.appliedAt ?? '9'),
  applied: (a, b) => (b.appliedAt ?? '').localeCompare(a.appliedAt ?? ''),
  company: (a, b) => a.company.localeCompare(b.company, locale()),
  cost: (a, b) => (b.costUsd ?? -1) - (a.costUsd ?? -1),
};

const percent = (n: number, of: number) => (of ? `${Math.round((100 * n) / of)}%` : '');

type Page = 'vacancies' | 'audit' | 'settings';
const pageOf = (hash: string): Page => (hash === '#audit' ? 'audit' : hash === '#settings' ? 'settings' : 'vacancies');

function DashboardPage() {
  useLang();
  useEffect(() => {
    document.title = `JobPanic: ${tr('вакансии', 'vacancies')}`;
  });
  const [data, setData] = useState<Dashboard | null>(null);
  const [mail, setMail] = useState<MailQuestions | null>(null);
  /** The Hirify queue's vacancies not decided yet (null: no key, or not read). */
  const [hirify, setHirify] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  /** A click on a company: all its vacancies, whatever the other filters. */
  const [company, setCompany] = useState('');
  const [adding, setAdding] = useState(false);
  // The audit and the settings have their own addresses (#audit, #settings), to come back to them.
  const [page, setPage] = useState<Page>(pageOf(location.hash));
  const show = (p: Page) => {
    setPage(p);
    history.replaceState(null, '', p === 'vacancies' ? location.pathname + location.search : `#${p}`);
  };
  // Each check is a new one.
  const [checking, setChecking] = useState(0);
  const list = useRef<HTMLElement>(null);
  // Only the newest answer counts.
  const asked = useRef(0);

  const load = useCallback(async (refresh: boolean) => {
    const n = ++asked.current;
    setBusy(refresh);
    try {
      const [d, m] = await Promise.all([dashboard(refresh), userMarks()]);
      if (n !== asked.current) return;
      setMarks(m);
      setData(d);
      setError('');
      if (d.link !== 'ok') return;
      const vs = vacancies({ ...d, ...m });
      // What the browser keeps for vacancies that have a folder goes there (lib/outcome.ts).
      if (refresh)
        void moveToFolders(vs)
          .then((moved) => void (moved.length && n === asked.current && load(false)))
          .catch((e) => void logProblem('outcomes not moved to the folders', e));
      const settings = await loadSettings();
      // The Telegram part takes a few seconds: the rest does not wait for it.
      // With the letters offering a job (the mail checks found them): the same queue.
      void Promise.all([
        settings.hirifyKey ? hirifyQueue(settings).then((q) => q.items).catch((e) => (void logProblem('Hirify queue not read', e), [])) : [],
        mailOffers(settings).then((r) => (r.offers ?? []).map(mailItem)).catch((e) => (void logProblem('mail offers not read', e), [])),
        loadDecisions(),
      ])
        // Those decided outside the Hirify window need nothing there either (the window marks them when opened).
        .then(([q, offers, stored]) => {
          const items = [...q, ...offers];
          // The messages read before the queue (only to go back to) need nothing.
          if (n === asked.current) setHirify(undecided(items, settled(items, stored, decidedPages(vs, m.outcomes))).filter((i) => !i.read).length);
        })
        .catch((e) => void logProblem('Hirify queue not read', e));
      const questions = await mailQuestions(settings);
      if (n === asked.current) setMail(questions);
    } catch (e) {
      void logProblem('dashboard', e);
      if (n === asked.current) setError(messageOf(e));
    } finally {
      if (n === asked.current) setBusy(false);
    }
  }, []);

  useEffect(() => {
    // The browser's copy at once, the companion's data when it answers; again when the user comes back to the page.
    let last = Date.now();
    void load(false).then(() => load(true));
    const again = () => {
      if (document.visibilityState !== 'visible' || Date.now() - last < 5000) return;
      last = Date.now();
      void load(true);
    };
    const onMsg = (m: { type?: string }) => {
      if (m?.type === 'dashboard') void load(true); // a click on the icon over this page
    };
    document.addEventListener('visibilitychange', again);
    window.addEventListener('focus', again); // also from a window of a vacancy
    browser.runtime.onMessage.addListener(onMsg);
    return () => {
      document.removeEventListener('visibilitychange', again);
      window.removeEventListener('focus', again);
      browser.runtime.onMessage.removeListener(onMsg);
    };
  }, [load]);

  const changed = useCallback((apps: Application[]) => {
    apps.forEach(storeApplication);
    void load(true);
  }, [load]);

  const [marks, setMarks] = useState<Awaited<ReturnType<typeof userMarks>>>({ outcomes: {}, rounds: {} });
  const all = useMemo(() => (data ? vacancies({ ...data, ...marks }) : []), [data, marks]);
  const shown = useMemo(() => {
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    const text = (v: Vacancy) => [v.company, v.title, v.location, v.site, v.note?.text, ...v.emails, ...v.links].join(' ').toLowerCase();
    if (company) return all.filter((v) => sameCompany(v.company, company)).sort(ORDER.applied);
    return all.filter((v) => matches(v, filter) && words.every((w) => text(v).includes(w))).sort(ORDER[sort]);
  }, [all, filter, query, sort, company]);
  const byCompany = useCallback((name: string) => {
    setCompany((c) => (c === name ? '' : name));
    list.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);

  const header = (
    <header>
      <h1>{tr('Мои вакансии', 'My vacancies')}</h1>
      <div className="row">
        {busy && <span className="spinner-inline" role="status" aria-label={tr('Обновляю', 'Updating')} />}
        <BuildBadge />
        <button title={tr('Обновить данные', 'Update the data')} disabled={busy} onClick={() => void load(true)}>↻</button>
        <button title={tr('Настройки', 'Settings')} onClick={() => show('settings')}>⚙</button>
      </div>
    </header>
  );
  const pages = (
    <nav className="row chips pages" role="tablist">
      <button role="tab" className={`chip ${page === 'vacancies' ? 'active' : ''}`} aria-selected={page === 'vacancies'} onClick={() => show('vacancies')}>{tr('Вакансии', 'Vacancies')}</button>
      <button role="tab" className={`chip ${page === 'audit' ? 'active' : ''}`} aria-selected={page === 'audit'} onClick={() => show('audit')} title={tr('Что плагин изменил во внешних службах (Gmail) и что к чему привязано', 'What the extension changed in outside services (Gmail), and what is linked where')}>
        🔍 {tr('Аудит', 'Audit')}
      </button>
      <button role="tab" className={`chip ${page === 'settings' ? 'active' : ''}`} aria-selected={page === 'settings'} onClick={() => show('settings')}>
        ⚙ {tr('Настройки', 'Settings')}
      </button>
    </nav>
  );
  if (page === 'audit') return <main className="dashboard">{header}{pages}<Audit /></main>;
  if (page === 'settings') return <main className="dashboard">{header}{pages}<SettingsForm /></main>;
  const failed = error && <div className="banner error">{error} <CopyForClaude /></div>;
  if (!data) return <main className="dashboard">{header}{failed || <p className="muted">{tr('Загружаю…', 'Loading…')}</p>}</main>;

  const count = (f: Filter) => all.filter((v) => matches(v, f)).length;
  const choose = (f: Filter) => {
    setFilter(f);
    list.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const tile = (f: Filter, label: string, note = '', hint = '') => (
    <button key={f} className={`tile ${filter === f ? 'active' : ''}`} aria-pressed={filter === f} title={hint} onClick={() => choose(filter === f ? 'all' : f)}>
      <span className="value">{count(f)}</span>
      <span>{label}</span>
      {note && <span className="muted small">{note}</span>}
    </button>
  );
  const sent = count('sent');
  const todos = TODOS.filter((t) => count(`todo:${t}`));
  const questions = mail?.questions ?? [];

  return (
    <main className="dashboard">
      {header}
      {pages}
      {failed}
      {data.link === 'offline' && (
        <div className="banner warn small">
          {tr('Companion недоступен', 'The companion is unavailable')}{data.at && `, ${tr('данные на', 'data as of')} ${fmtDate(data.at)}`}.{' '}
          {tr('Письма, заметки и ручные отклики можно менять, когда он работает.', 'Letters, notes and manual applications can be changed when it is running.')}
        </div>
      )}
      {data.waiting > 0 && <div className="banner warn small">{tr(`Отметок ждут отправки: ${data.waiting}.`, `Marks waiting to be sent: ${data.waiting}.`)}</div>}

      <section>
        <h2>{tr('Что сделать', 'What to do')}</h2>
        {!checking && questions.map((q) => <div key={`${q.id} ${q.linked}`} className="mail"><Question q={q} onAnswer={(r) => changed(r.applications)} /></div>)}
        {todos.length > 0 || hirify ? (
          <div className="tiles">
            {!!hirify && (
              <button className="tile" title={tr('Новые вакансии от бота Hirify в Telegram и письма с предложениями работы: разобрать по очереди в отдельной вкладке', 'New vacancies from the Hirify bot in Telegram and letters offering a job: go through them one by one in a tab of their own')} onClick={openHirifyQueue}>
                <span className="value">{hirify}</span>
                <span>{tr('Разобрать Hirify', 'Go through Hirify')}</span>
              </button>
            )}
            {todos.map((t) => tile(`todo:${t}`, todoText(t).label, '', todoText(t).hint))}
          </div>
        ) : (
          !questions.length && <div className="muted">{tr('Сейчас ничего не ждёт вашего действия.', 'Nothing is waiting for you now.')}</div>
        )}
        <div className="row actions">
          <button className="primary" onClick={() => setAdding(!adding)} aria-expanded={adding}>＋ {tr('Добавить отклик вручную', 'Add an application by hand')}</button>
          <button title={tr('Найти в Gmail новые письма по вакансиям', 'Find new letters about the vacancies in Gmail')} onClick={() => setChecking(checking + 1)}>✉ {tr('Проверить почту', 'Check the mail')}</button>
          {mail?.checkedAt && <span className="muted small">{tr('Почта проверена', 'The mail was checked')} {fmtDate(mail.checkedAt)}</span>}
        </div>
        {adding && <ManualForm onAdded={(a) => changed([a])} onClose={() => setAdding(false)} />}
        {checking > 0 && (
          <div className="card">
            <div className="row end"><button className="linklike" onClick={() => (setChecking(0), void load(true))}>{tr('Скрыть', 'Hide')}</button></div>
            <MailCheck key={checking} onChanged={load} />
          </div>
        )}
      </section>

      <section>
        <h2>{tr('Как идут дела', 'How it goes')}</h2>
        <div className="tiles">
          {tile('all', tr('Все вакансии', 'All vacancies'), tr(`подходят или в работе: ${count('mine')}`, `fit or in progress: ${count('mine')}`))}
          {tile('sent', tr('Отклики', 'Applications'))}
          {tile('received', tr('Получение подтверждено', 'Confirmed as received'), percent(count('received'), sent), tr('Пришёл автоответ «резюме получено»', 'An automatic “application received” came'))}
          {tile('answered', tr('Ответили', 'Answered'), percent(count('answered'), sent), tr('Написал человек, позвали на собеседование или отказали. Автоответы не считаются', 'A person wrote, invited or refused. Automatic letters do not count'))}
          {/* Now (the user, 2026-12-07): an interview ahead; one that took place waits for their answer, under "Waiting for them". How many got to one is the funnel's. */}
          {tile('interviewed', tr('Идут собеседования', 'Interviewing'), percent(count('interviewed'), sent), tr('Собес назначен и ещё не прошёл, или вы отметили, что ждёте собеса', 'An interview is set and has not taken place yet, or you marked that you wait for one'))}
          {tile('turn:them', turnLabel('them'), percent(count('turn:them'), sent), tr('Ход за компанией: ждём ответа на отклик, после собеса или на ваше письмо', 'The company’s move: an answer to the application, after an interview or to your letter'))}
          {/* Without a share: it counts the applications not sent yet too. */}
          {tile('turn:me', turnLabel('me'), '', tr('Ход за вами: ответить на письмо, пройти собес до срока, дослать отклик', 'Your move: answer a letter, do an interview by its day, send the application'))}
          {count('turn:both') > 0 && tile('turn:both', turnLabel('both'), percent(count('turn:both'), sent), tr('Каждый что-то обещал (вы отметили вручную)', 'Each promised something (marked by hand)'))}
          {tile('refused', tr('Отказы', 'Rejections'), percent(count('refused'), sent))}
          {count('offer') > 0 && tile('offer', tr('Офферы', 'Offers'), percent(count('offer'), sent))}
        </div>
        <div className="muted small">{tr('Проценты считаются от числа откликов. Ответы известны из привязанных писем и ваших отметок.', 'Percentages are of the applications sent. Answers are known from the linked letters and your marks.')}</div>
        <div className="columns">
          <Funnel list={all} />
          <Days list={all} />
          <Breakdown list={all} />
        </div>
      </section>

      <section ref={list}>
        <h2>{tr('Вакансии', 'Vacancies')}</h2>
        <div className="row filters">
          <input type="search" value={query} placeholder={tr('Компания, позиция, адрес, заметка…', 'Company, position, address, note…')} aria-label={tr('Поиск', 'Search')} onChange={(e) => setQuery(e.target.value)} />
          <select value={sort} aria-label={tr('Порядок', 'Order')} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="recent">{tr('Сначала свежие события', 'Latest events first')}</option>
            <option value="waiting">{tr('Дольше всех без ответа', 'Longest without an answer')}</option>
            <option value="applied">{tr('По дате отклика', 'By application date')}</option>
            <option value="company">{tr('По компании', 'By company')}</option>
            <option value="cost">{tr('Сначала дорогие', 'Most expensive first')}</option>
          </select>
          <button title={tr('Перечитать вакансии из companion и памяти браузера', 'Read the vacancies again from the companion and the browser’s memory')} disabled={busy} onClick={() => void load(true)}>
            ↻ {busy ? tr('Обновляю…', 'Updating…') : tr('Обновить', 'Refresh')}
          </button>
        </div>
        <div className="row chips">
          <Chip on={filter === 'all'} onClick={() => setFilter('all')}>{tr('Все', 'All')} {all.length}</Chip>
          {TURNS.filter((t) => count(`turn:${t}`)).map((t) => (
            <Chip key={t} on={filter === `turn:${t}`} onClick={() => setFilter(`turn:${t}`)}>{turnLabel(t)} {count(`turn:${t}`)}</Chip>
          ))}
          {PHASES.filter((p) => count(`phase:${p}`)).map((p) => (
            <Chip key={p} on={filter === `phase:${p}`} onClick={() => setFilter(`phase:${p}`)}>{phaseLabel(p)} {count(`phase:${p}`)}</Chip>
          ))}
          {RESOLUTIONS.filter((r) => count(`res:${r}`)).map((r) => (
            <Chip key={r} on={filter === `res:${r}`} onClick={() => setFilter(`res:${r}`)}>{resolutionLabel(r)} {count(`res:${r}`)}</Chip>
          ))}
        </div>
        {company && (
          <div className="banner small">
            {tr('Все вакансии компании', 'All vacancies of the company')} <b>{company}</b>, {tr('по дате отклика', 'by application date')}.{' '}
            <button className="linklike" onClick={() => setCompany('')}>✕ {tr('Показать все', 'Show all')}</button>
          </div>
        )}
        <div className="muted small" role="status">
          {!company && filter.startsWith('todo:') && `${todoText(filter.slice(5) as Todo).label}: ${todoText(filter.slice(5) as Todo).hint}. `}
          {tr('Показано', 'Shown')}: {shown.length} {tr('из', 'of')} {all.length}
        </div>
        {shown.length > 0 && <Table list={shown} online={data.link === 'ok'} waiting={data.waiting > 0} onChanged={changed} onCompany={byCompany} />}
        {shown.length > 0 && <Spent list={shown} />}
        {!shown.length && (
          <p className="muted">{all.length ? tr('Под эти условия ничего не подходит.', 'Nothing matches.') : busy ? tr('Загружаю…', 'Loading…') : tr('Вакансий пока нет.', 'No vacancies yet.')}</p>
        )}
      </section>
    </main>
  );
}

function MailCheck({ onChanged }: { onChanged: (refresh: boolean) => Promise<void> }) {
  // The check stores what it changed by itself.
  const changed = useCallback(() => void onChanged(false), [onChanged]);
  return <Mail onChanged={changed} />;
}

function Chip({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return <button className={`chip ${on ? 'active' : ''}`} aria-pressed={on} onClick={onClick}>{children}</button>;
}

const DAYS = 14;

/** How the ended ones are drawn in the funnel: a refusal red, an offer green, the rest grey. */
const endColor = (r: Resolution) => (r === 'rejected' ? 'no' : r === 'offer' ? 'yes' : 'other');

/** How far the vacancies got; in colour, those that ended at each step, by how. */
function Funnel({ list }: { list: Vacancy[] }) {
  const steps = funnel(list);
  const sent = steps[0]!.count;
  const max = Math.max(1, sent);
  const name = { sent: tr('Отклики', 'Applications'), answered: tr('Ответили', 'Answered'), interview: tr('Собеседования', 'Interviews') };
  const present = RESOLUTIONS.filter((r) => steps.some((s) => s.ended[r]));
  return (
    <div className="card">
      <h3>{tr('Воронка', 'Funnel')}</h3>
      <div className="small">{tr(`Из ${list.length} вакансий`, `Of ${list.length} vacancies`)}</div>
      <ol className="funnel">
        {steps.map(({ step, round, count, ended }) => {
          const label = round && round > 1 ? tr(`${round}-й раунд`, `Round ${round}`) : name[step];
          const share = step === 'sent' ? '' : percent(count, sent);
          const done = RESOLUTIONS.filter((r) => ended[r]);
          const endedCount = done.reduce((n, r) => n + ended[r]!, 0);
          const text = [`${label}: ${count}${share ? ` (${share})` : ''}`, ...done.map((r) => `${resolutionLabel(r)}: ${ended[r]}`)].join(', ');
          return (
            <li key={`${step}${round ?? ''}`} tabIndex={0} aria-label={text} title={text} className={round && round > 1 ? 'round' : undefined}>
              <span className="label">{label} <b>{count}</b>{share && <span className="muted"> · {share}</span>}</span>
              <span className="track">
                <span className="bar" style={{ width: `${(100 * count) / max}%` }}>
                  {count > endedCount && <span className="on" style={{ flexGrow: count - endedCount }} />}
                  {done.map((r) => <span key={r} className={endColor(r)} style={{ flexGrow: ended[r] }} />)}
                </span>
              </span>
              <span className="refused">{ended.rejected ? <>✕ {ended.rejected}</> : ''}</span>
            </li>
          );
        })}
      </ol>
      <div className="muted small legend">
        <span><span className="swatch on" /> {tr('в работе или дошли дальше', 'in progress or got further')}</span>
        {present.map((r) => <span key={r}><span className={`swatch ${endColor(r)}`} /> {resolutionLabel(r)}</span>)}
      </div>
      <div className="muted small">{tr('Цветом — чем закончилось на этом этапе. Проценты от числа откликов. Собеседование считается, даже если потом пришёл отказ.', 'In colour: how it ended at this step. Percentages are of the applications sent. An interview counts even if a rejection came after it.')}</div>
    </div>
  );
}

/** The applications sent on each of the last days. */
function Days({ list }: { list: Vacancy[] }) {
  const days = sentByDay(list, DAYS);
  const max = Math.max(1, ...days.map((d) => d.count));
  const sum = (n: number) => days.slice(-n).reduce((s, d) => s + d.count, 0);
  const dayText = (d: Date) => d.toLocaleDateString(locale(), { day: '2-digit', month: '2-digit' });
  return (
    <div className="card">
      <h3>{tr('Отклики по дням', 'Applications by day')}</h3>
      <div className="small">{tr('Сегодня', 'Today')}: <b>{sum(1)}</b> · {tr('за 7 дней', 'in 7 days')}: <b>{sum(7)}</b></div>
      <ol className="days">
        {days.map(({ day, count }, i) => (
          <li key={i} tabIndex={0} aria-label={`${dayText(day)}: ${count}`}>
            <span className="tip">{dayText(day)}: <b>{count}</b></span>
            <span className="bar" style={{ height: `${(100 * count) / max}%` }} />
          </li>
        ))}
      </ol>
      <div className="row small muted axis"><span>{dayText(days[0]!.day)}</span><span>{tr('максимум', 'maximum')}: {Math.max(...days.map((d) => d.count))}</span><span>{dayText(days.at(-1)!.day)}</span></div>
    </div>
  );
}

/** Where the answers come from. */
function Breakdown({ list }: { list: Vacancy[] }) {
  const groups: [string, Share[]][] = [
    [tr('Резюме', 'Resume'), shares(list, (v) => [v.template ? templateLabel(v.template) : tr('другое', 'other')])],
    [tr('Фокус', 'Focus'), shares(list, (v) => (!v.analysed ? [tr('без анализа', 'not analysed')] : v.focus.length ? v.focus.map(focusLabel) : [tr('без фокуса', 'none')]))],
    [tr('Сайт', 'Site'), shares(list, (v) => [siteLabel(v.site)])],
  ];
  return (
    <div className="card">
      <h3>{tr('Откуда приходят ответы', 'Where the answers come from')}</h3>
      <table className="small">
        <thead>
          <tr><th /><th>{tr('откликов', 'sent')}</th><th>{tr('ответили', 'answered')}</th><th>{tr('собес', 'interview')}</th><th>{tr('отказ', 'rejected')}</th></tr>
        </thead>
        {groups.map(([name, rows]) => (
          <tbody key={name}>
            <tr><th colSpan={5} className="muted">{name}</th></tr>
            {rows.map((r) => (
              <tr key={r.key}>
                <td>{r.key}</td><td>{r.sent}</td>
                <td>{r.answered}{r.answered > 0 && <span className="muted"> · {percent(r.answered, r.sent)}</span>}</td>
                <td>{r.interview}</td><td>{r.rejected}</td>
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <div className="muted small">{tr('Вакансия с несколькими фокусами входит в каждый. Пока ответов мало, разница может быть случайной.', 'A vacancy with several focuses counts in each. While there are few answers, differences may be chance.')}</div>
    </div>
  );
}

/** The cost of the vacancy, as History counts it. */
function Cost({ v }: { v: Vacancy }) {
  if (v.costUsd == null) return <span className="muted" title={tr('Стоимость неизвестна: часть анализов ещё не сохранена компаньоном или сделана до учёта цен', 'The cost is unknown: some analyses are not saved by the companion yet, or were made before prices were counted')}>💲 ?</span>;
  return (
    <span title={tr('Анализы вакансии, поиск первоисточника и чаты в браузере', 'The analyses of the vacancy, the original posting search and the chats in the browser') + (v.costApprox ? tr(' (оценка claude -p по ценам API, подписка не списывает за вызов)', ' (claude -p estimate at API prices; the subscription is not charged per call)') : '')}>
      💲 {v.costApprox && '≈'}{usd(v.costUsd)}
    </span>
  );
}

/** Under the list: what the vacancies shown cost together. */
function Spent({ list }: { list: Vacancy[] }) {
  const known = list.filter((v) => v.costUsd != null);
  const total = sumCosts(known.map((v) => v.costUsd));
  const approx = known.some((v) => v.costApprox);
  return (
    <div className="card small spent">
      {tr('Потрачено на показанные вакансии', 'Spent on the vacancies shown')}: <b>{approx && '≈'}{usd(total ?? 0)}</b>
      {known.length > 0 && <span className="muted"> · {tr('в среднем', 'on average')} {usd((total ?? 0) / known.length)}</span>}
      {known.length < list.length && <span className="muted"> · {tr(`без ${list.length - known.length} с неизвестной стоимостью`, `not counting ${list.length - known.length} of unknown cost`)}</span>}
    </div>
  );
}

const MARK_ICON: Record<Mark['kind'], string> = { applied: '📨', interview: '🎤', rejected: '❌' };
const markName = (k: Mark['kind']) => ({ applied: tr('Отклик отправлен', 'Application sent'), interview: tr('Собес', 'Interview'), rejected: tr('Отказ', 'Rejected') })[k];

/** What can be done with a vacancy right from its row: the marks, its folder, its resume. */
function Actions({ v, online, waiting, onChanged }: { v: Vacancy; online: boolean; waiting: boolean; onChanged: (apps: Application[]) => void }) {
  const on = { applied: v.marked, interview: !!v.interviewAt, rejected: !!v.rejectedAt };
  // Only "sent" makes the application the others need.
  const closed = !v.sent && !!v.resolution; // "Not mine", "Duplicate", "Taken down" before sending
  const kinds: Mark['kind'][] = closed ? [] : v.application ? ['applied', 'interview', 'rejected'] : v.phase === 'unfit' ? [] : ['applied'];
  return (
    <div className="row acts">
      {/* The folder first: the user's decision. */}
      {v.folder && online && (
        <MarkButton id={v.id} failed="vacancy folder not opened" on={false} label="📂" title={tr('Открыть папку вакансии с резюме', 'Open the vacancy folder with the resume')} toggle={async () => void (await openFolder(await loadSettings(), v.id))} />
      )}
      {kinds.map((kind) => (
        <MarkButton
          key={kind}
          id={v.id}
          failed={`${kind} mark not changed`}
          on={on[kind]}
          label={on[kind] ? `✓${MARK_ICON[kind]}` : MARK_ICON[kind]}
          title={`${markName(kind)}: ${on[kind] ? tr('снять отметку', 'take the mark back') : tr('поставить отметку', 'set the mark')}`}
          toggle={async () => {
            // Behind the marks still waiting, as in History.
            const app = await setMark(v.id, kind, !on[kind], !online || waiting);
            onChanged(app ? [app] : []);
          }}
        />
      ))}
      {!v.application && v.analysed && v.phase !== 'unfit' && !closed && online && (
        <MarkButton
          id={v.id}
          failed="resume not prepared"
          on={false}
          label="📄"
          title={tr('Резюме: создать папку вакансии, подготовить резюме под неё и открыть в Word', 'Resume: create the vacancy folder, tailor the resume to it and open it in Word')}
          toggle={async () => {
            await prepareCv(await loadSettings(), v.id);
            onChanged([]);
          }}
        />
      )}
      {/* Last and red: not to be taken for another action (the user's decision). */}
      {online && (
        <MarkButton
          id={v.id}
          failed="vacancy not removed"
          on={false}
          label="🗑"
          className="danger"
          title={tr('Удалить вакансию: её папку и все анализы (переносятся в папку deleted)', 'Remove the vacancy: its folder and every analysis (moved to the deleted folder)')}
          toggle={async () => {
            if (!confirm(tr(`Удалить «${v.title || v.company}»${v.company ? ` (${v.company})` : ''}? Папка вакансии с резюме и письмами и все её анализы уйдут из списков в папку deleted.`, `Remove “${v.title || v.company}”${v.company ? ` (${v.company})` : ''}? The vacancy folder with the resume and letters and all its analyses leave the lists for the deleted folder.`))) return;
            await deleteVacancy(await loadSettings(), v.ids);
            onChanged([]);
          }}
        />
      )}
    </div>
  );
}

/** The last event is what the first line says already (a refusal under "Rejected"): only its date is left. */
const lastIsState = (v: Vacancy): boolean => !v.last.mine && (v.resolution ? v.last.what === v.resolution : !v.turn && v.last.what === v.phase);

/** What the one column leaves out: the step a finished one got to, the date of sending, the filters failed. */
const stateHint = (v: Vacancy): string =>
  [
    reachedLabel(v),
    v.appliedAt && `${tr('Отклик', 'Sent')}: ${fmtDate(v.appliedAt)}`,
    v.phase === 'unfit' && v.failed.length && `${tr('Не прошла', 'Did not pass')}: ${v.failed.map(shortQuestion).join(', ')}`,
  ].filter(Boolean).join('\n');

const applications = (n: number) => tr(`+${n} ${n % 10 === 1 && n % 100 !== 11 ? 'отклик' : [2, 3, 4].includes(n % 10) && ![12, 13, 14].includes(n % 100) ? 'отклика' : 'откликов'}`, `+${n} application${n === 1 ? '' : 's'}`);

type RowProps = { online: boolean; waiting: boolean; onChanged: (apps: Application[]) => void; onCompany: (company: string) => void };

/**
 * A vacancy in one row, two lines at most: the less important facts are under the main ones, and the columns of the
 * least important are hidden on narrower screens (style.css). Never a horizontal scroll. A click anywhere but on a
 * button or a link opens the vacancy's page.
 */
function Row({ v, online, waiting, onChanged, onCompany }: RowProps & { v: Vacancy }) {
  const details = [v.location, v.links[0] ? hostOf(v.links[0]) : v.site, v.template && v.template !== 'not_mine' && templateLabel(v.template), ...v.focus.map(focusLabel)].filter(Boolean).join(' · ');
  const page = vacancyPage(v.id);
  const [editing, setEditing] = useState(false);
  const [title, setTitleText] = useState('');
  const titleAction = useAction(v.id);
  const saveTitle = () =>
    titleAction.run('position not changed', async () => {
      const { application } = await setTitle(await loadSettings(), v.id, title);
      setEditing(false);
      onChanged([application]);
    });
  return (
    <tr
      className={v.resolution ?? v.phase}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('a, button, input, form')) void browser.tabs.create({ url: page });
      }}
    >
      <td className="title">
        {editing ? (
          <form className="row title-edit" onSubmit={(e) => (e.preventDefault(), void saveTitle())}>
            <input autoFocus value={title} aria-label={tr('Позиция', 'Position')} onChange={(e) => setTitleText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setEditing(false)} />
            <button type="submit" disabled={titleAction.busy || !title.trim()}>✓</button>
            <button type="button" onClick={() => setEditing(false)}>✕</button>
            {titleAction.error && <span className="no">⚠ {titleAction.error}</span>}
          </form>
        ) : (
          <a href={page} target="_blank" rel="noreferrer">{v.title || tr('Без названия', 'No title')}</a>
        )}
        {!editing && v.folder && online && (
          <button className="linklike" title={tr('Изменить позицию вручную', 'Edit the position by hand')} onClick={() => (setTitleText(v.title), setEditing(true))}> ✎</button>
        )}
        {v.manual && <span title={tr('Добавлен вручную', 'Added by hand')}> ✍</span>}
        {v.note && <span title={v.note.text + (v.notes > 1 ? ` (+${v.notes - 1})` : '')}> 📝</span>}
        <div className="muted sub">{details}</div>
      </td>
      <td className="company">
        <button className="linklike" title={tr('Показать все вакансии этой компании', 'Show all vacancies of this company')} onClick={() => onCompany(v.company)}>{v.company || '—'}</button>
        {v.sameCompany > 0 && <div className="sub"><button className="linklike more" title={tr('Другие отклики в эту компанию', 'Other applications to this company')} onClick={() => onCompany(v.company)}>{applications(v.sameCompany)}</button></div>}
      </td>
      {/* One column (the user's decision, 2026-12-05): how it ended, else where it is; then what to do and the last event. */}
      <td className="state" title={stateHint(v)}>
        <StateBadge v={v} />
        {v.doubt && <span title={tr('Собесы из писем: проверьте вручную на странице вакансии', 'Interviews from the letters: check them by hand on the vacancy’s page')}> ⚠</span>}
        <div className="sub">
          {stepDetail(v) ? (
            <span className={v.turn && v.turn !== 'them' ? 'todo' : undefined} title={v.todo ? todoText(v.todo).hint : undefined}>{stepDetail(v)} · </span>
          ) : (
            v.todo && v.todo !== v.phase && v.todo !== 'mine' && !(v.todo === 'meeting' && v.turn === 'meeting') && <span className="todo" title={todoText(v.todo).hint}>{todoText(v.todo).label} · </span>
          )}
          <span className="muted">
            {!lastIsState(v) && `${lastLabel(v.last)} `}{fmtDate(v.last.at)}
            {v.letters > 0 && ` · ✉ ${v.letters}`}
          </span>
        </div>
      </td>
      <td className="num"><Cost v={v} /></td>
      <td className="acts-cell"><Actions v={v} online={online} waiting={waiting} onChanged={onChanged} /></td>
    </tr>
  );
}

function Table({ list, ...props }: RowProps & { list: Vacancy[] }) {
  return (
    <table className="vacancies small">
      <thead>
        <tr>
          <th>{tr('Позиция', 'Position')}</th>
          <th>{tr('Компания', 'Company')}</th>
          <th className="state">{tr('Стадия', 'Stage')}</th>
          <th className="num">{tr('Стоимость', 'Cost')}</th>
          <th className="acts-cell">{tr('Действия', 'Actions')}</th>
        </tr>
      </thead>
      <tbody>{list.map((v) => <Row key={v.id} v={v} {...props} />)}</tbody>
    </table>
  );
}

mount(<DashboardPage />);
