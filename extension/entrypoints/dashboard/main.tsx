import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useWaited } from '../../lib/use-waited.ts';
import { tr } from '../../../shared/i18n.ts';
import type { MailQuestions } from '../../../shared/mail.ts';
import { type Companies, namesGiven, shareCompany } from '../../../shared/company.ts';
import { fmtDate } from '../../lib/ApplicationInfo.tsx';
import { messageOf } from '../../../shared/problems.ts';
import { BuildBadge } from '../../lib/BuildBadge.tsx';
import { type Application, hirifyArrivals, hirifyQueue, mailOffers, mailQuestions } from '../../lib/companion.ts';
import { onDataChanged } from '../../lib/changes.ts';
import { useCompanionBack } from '../../lib/companion-back.ts';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';
import { type Todo, decidedPages, foundBy, vacanciesOf } from '../../lib/dashboard.ts';
import { type Dashboard, dashboard, storeApplication } from '../../lib/engine-client.ts';
import { useLang } from '../../lib/lang.ts';
import { Mail, Question } from '../../lib/Mail.tsx';
import { mount } from '../../lib/mount.tsx';
import { logProblem } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';
import { SettingsForm } from '../../lib/SettingsForm.tsx';
import { mailItem, queueDecisions, undecided } from '../../lib/hirify-queue.ts';
import { userMarks } from '../../lib/duplicates.ts';
import { moveToFolders } from '../../lib/outcome.ts';
import { phaseLabel, resolutionLabel, turnLabel } from '../../lib/stage.ts';
import { Audit } from './Audit.tsx';
import { Breakdown, DAYS, Days, Funnel } from './Charts.tsx';
import { type ChartFilter, type Filter, ORDER, PHASES, RESOLUTIONS, type Sort, TODOS, TURNS, matches, percent, todoText } from './common.ts';
import { ManualForm } from './ManualForm.tsx';
import { FeedbackButton } from './FeedbackButton.tsx';
import { Spent, Table } from './Table.tsx';
import { ON_PHONE } from '../../lib/platform.ts';

/** A tab of its own (the user's decision, 2026-12-02): the originals it opens go next to it, in the same window. */
const openHirifyQueue = () => void browser.tabs.create({ url: browser.runtime.getURL('/hirify.html') });
type Page = 'vacancies' | 'audit' | 'settings';
const pageOf = (hash: string): Page => (hash === '#audit' ? 'audit' : hash === '#settings' ? 'settings' : 'vacancies');

function DashboardPage() {
  useLang();
  useEffect(() => {
    document.title = `JobPanic: ${tr('вакансии', 'vacancies')}`;
  });
  const [data, setData] = useState<Dashboard | null>(null);
  const [marks, setMarks] = useState<Awaited<ReturnType<typeof userMarks>>>({ outcomes: {}, rounds: {} });
  const [mail, setMail] = useState<MailQuestions | null>(null);
  /** The Hirify queue's vacancies not decided yet (null: no key, or not read). */
  const [hirify, setHirify] = useState<number | null>(null);
  /** When the Hirify bot's vacancies came over the chart's days (null: no Telegram, or not read yet). */
  const [arrivals, setArrivals] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useWaited('vacancies', !data && !error && 'load', { opened: true, failed: !!error });
  useWaited('refresh', busy && 'load', { failed: !!error });
  const [chosen, setChosen] = useState<Filter | ChartFilter>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<Sort>('recent');
  /** A click on a company: all its vacancies, whatever the other filters; closed (also by the search or the order), the filter chosen before is back. */
  const [company, setCompany] = useState<Companies | null>(null);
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
  /** How many times `load` has put its data on the page. */
  const loaded = useRef(0);

  const load = useCallback(async (refresh: boolean) => {
    const n = ++asked.current;
    setBusy(refresh);
    try {
      // The Hirify vacancies analysed ahead and not shown yet are not in it (their rows say so: lib/engine.ts).
      const [d, m] = await Promise.all([dashboard(refresh), userMarks()]);
      if (n !== asked.current) return;
      loaded.current++;
      setMarks(m);
      setData(d);
      setError('');
      if (d.link !== 'ok') return;
      const vs = vacanciesOf(d, m);
      // What the browser keeps for vacancies that have a folder goes there (lib/outcome.ts).
      if (refresh)
        void moveToFolders(vs)
          .then((moved) => void (moved.length && n === asked.current && load(false)))
          .catch((e) => void logProblem('outcomes not moved to the folders', e));
      const settings = await loadSettings();
      // The Telegram part takes a few seconds: the rest does not wait for it.
      void hirifyArrivals(settings, DAYS)
        .then((r) => void (n === asked.current && setArrivals(r.at)))
        .catch((e) => void logProblem('Hirify arrivals not read', e));
      // With the letters offering a job (the mail checks found them): the same queue.
      void Promise.all([
        settings.hirifyKey ? hirifyQueue(settings).then((q) => q.items).catch((e) => (void logProblem('Hirify queue not read', e), [])) : [],
        mailOffers(settings).then((r) => (r.offers ?? []).map(mailItem)).catch((e) => (void logProblem('mail offers not read', e), [])),
      ])
        // Those decided outside the Hirify window need nothing there either (the window marks them when opened).
        .then(async ([q, offers]) => {
          const items = [...q, ...offers];
          const decided = await queueDecisions(items, decidedPages(vs, m.outcomes), m.outcomes);
          if (n === asked.current) setHirify(undecided(items, decided).length);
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

  // Changed in another tab: from the browser's copy at once, whatever `load` is doing; what the companion said of itself stays.
  useEffect(() => {
    const show = async (): Promise<void> => {
      const before = loaded.current;
      const [d, m] = await Promise.all([dashboard(false), userMarks()]);
      if (loaded.current !== before) return show();
      setMarks(m);
      setData((old) => old && { ...d, link: old.link });
    };
    return onDataChanged(() => void show().catch((e) => logProblem('dashboard: changes not read', e)));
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

  const off = useCompanionBack(data?.link === 'offline', () => load(true));

  const changed = useCallback((apps: Application[]) => {
    apps.forEach(storeApplication);
    void load(true);
  }, [load]);

  const all = useMemo(() => (data ? vacanciesOf(data, marks) : []), [data, marks]);
  const shown = useMemo(() => {
    if (company) return all.filter((v) => shareCompany(v, company)).sort(ORDER.applied);
    return all.filter((v) => matches(v, chosen) && foundBy(query, v, v.location, v.site, v.note?.text, ...v.links)).sort(ORDER[sort]);
  }, [all, chosen, query, sort, company]);
  const byCompany = useCallback((of: Companies) => {
    setCompany((c) => (!of.company || (c && namesGiven(c).join('\n') === namesGiven(of).join('\n')) ? null : of));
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
  const failed = error && <ErrorBanner message={error} />;
  if (!data) return <main className="dashboard">{header}{failed || <p className="muted">{tr('Загружаю…', 'Loading…')}</p>}</main>;

  const count = (f: Filter) => all.filter((v) => matches(v, f)).length;
  /** The filter in effect: none is while a company's vacancies are shown, and choosing one closes them. */
  const filter = company ? undefined : chosen;
  const setFilter = (f: Filter | ChartFilter) => (setCompany(null), setChosen(f));
  const choose = (f: Filter | ChartFilter) => {
    setFilter(f);
    list.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  const picked = typeof filter === 'object' ? filter : undefined;
  const pick = (f: ChartFilter) => (picked?.key === f.key ? setFilter('all') : choose(f));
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
      {off && (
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
          {/* The phone has no panel over a job page: a link or a text is given here, or with "Share" (docs/mobile.md). */}
          {ON_PHONE && <button className="primary" onClick={() => location.assign('/app/share.html')}>🔎 {tr('Разобрать вакансию', 'Analyse a vacancy')}</button>}
          <button className="primary" onClick={() => setAdding(!adding)} aria-expanded={adding}>＋ {tr('Добавить отклик вручную', 'Add an application by hand')}</button>
          <button title={tr('Найти в Gmail новые письма по вакансиям', 'Find new letters about the vacancies in Gmail')} onClick={() => setChecking(checking + 1)}>✉ {tr('Проверить почту', 'Check the mail')}</button>
          {!ON_PHONE && <FeedbackButton />}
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
          {tile('answered', tr('Ответили', 'Answered'), percent(count('answered'), sent), tr('Написал человек, позвали на собеседование или отказали. Автоответ «получено» не считается', 'A person wrote, invited or refused. An automatic “received” does not count'))}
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
        {/* The wide charts on the left, the funnel over the one by day; the tall table on the right (the user's request, 2026-12-08). */}
        <div className="charts">
          <div className="wide">
            <Funnel list={all} picked={picked?.key} onPick={pick} />
            <Days list={all} outcomes={marks.outcomes} arrivals={arrivals} picked={picked?.key} onPick={pick} />
          </div>
          <Breakdown list={all} picked={picked?.key} onPick={pick} />
        </div>
      </section>

      <section ref={list}>
        <h2>{tr('Вакансии', 'Vacancies')}</h2>
        <div className="row filters">
          <input type="search" value={query} placeholder={tr('Компания, позиция, e-mail, ссылка, заметка…', 'Company, position, e-mail, link, note…')} aria-label={tr('Поиск', 'Search')} onChange={(e) => (setCompany(null), setQuery(e.target.value))} />
          <select value={sort} aria-label={tr('Порядок', 'Order')} onChange={(e) => (setCompany(null), setSort(e.target.value as Sort))}>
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
          {count('undecided') > 0 && <Chip on={filter === 'undecided'} onClick={() => setFilter('undecided')}>{tr('Не решено', 'Not decided')} {count('undecided')}</Chip>}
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
            {tr('Все вакансии компании', 'All vacancies of the company')} <b>{namesGiven(company).join(', ')}</b>, {tr('по дате отклика', 'by application date')}.{' '}
            <button className="linklike" onClick={() => setCompany(null)}>✕ {tr('Закрыть', 'Close')}</button>
          </div>
        )}
        {picked && (
          <div className="banner small">
            {tr('Из графика', 'From the chart')}: <b>{picked.label}</b>.{picked.note && ` ${picked.note}.`}{' '}
            <button className="linklike" onClick={() => setFilter('all')}>✕ {tr('Показать все', 'Show all')}</button>
          </div>
        )}
        <div className="muted small" role="status">
          {typeof filter === 'string' && filter.startsWith('todo:') && `${todoText(filter.slice(5) as Todo).label}: ${todoText(filter.slice(5) as Todo).hint}. `}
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

mount(<DashboardPage />, false);
