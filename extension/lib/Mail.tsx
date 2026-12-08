import { writerOf } from '../../shared/mail-address.ts';
import { useCallback, useEffect, useRef, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { type MailAnswer, type MailCheck, type MailProgress, type MailQuestion, type MailRef, type MailReport, addLinked, addReported, inTelegram, mailKindLabel } from '../../shared/mail.ts';
import { usd } from '../../shared/price.ts';
import { type Application, answerMail, checkMail, mailProgress } from './companion.ts';
import { hirifyApplications } from './hirify.ts';
import { ApplicationLink, Letters, fmtDate } from './ApplicationInfo.tsx';
import { CopyForClaude } from './CopyForClaude.tsx';
import { storeApplication } from './engine-client.ts';
import { Progress } from './Progress.tsx';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** The ✉ button, or a click on the icon over Gmail: opening it checks Gmail. The companion goes on when the panel is closed; a check on its way is joined. */
export function Mail({ onChanged }: { onChanged: (a: Application) => void }) {
  const [result, setResult] = useState<MailCheck<Application> | null>(null);
  const [error, setError] = useState('');
  // A check runs long: what it changed goes to the panel as it is then, not as it was when the check began.
  const latest = useRef(onChanged);
  latest.current = onChanged;
  // Stored first: a page that reads the browser's copy (the dashboard) then sees them.
  const changed = useCallback((apps: Application[]) => {
    void Promise.all(apps.map(storeApplication)).then(() => apps.forEach((a) => latest.current(a)));
  }, []);
  useEffect(() => {
    loadSettings()
      // With a Hirify key: its applications first, so that Hirify's letters find their vacancy and its marks are set.
      .then(async (s) => checkMail(s, s.hirifyKey ? await hirifyApplications(s.hirifyKey).catch((e) => (void logProblem('Hirify applications not read', e), [])) : []))
      .then((r) => {
        // Their texts name letters: the log says only how many.
        const failed = r.report.problems.length;
        if (failed) void logProblem('mail: not everything was done', new Error(`${failed}`));
        changed(r.applications);
        setResult(r);
      })
      .catch((e) => (void logProblem('mail not checked', e), setError(messageOf(e))));
    // Once per opening: every check costs calls of Claude.
  }, []);

  if (error) return <div className="banner error">{error} <CopyForClaude /></div>;
  if (!result) return <Checking />;
  const { report, previous, questions } = result;
  return (
    <div className="mail">
      {questions.length > 0 && <h3>{tr('Нужен ваш ответ', 'Your answer is needed')}</h3>}
      {questions.map((q) => (
        <Question
          key={`${q.id} ${q.linked}`} // a thread and its first letter share the id
          q={q}
          onAnswer={(r) => {
            changed(r.applications);
            setResult((old) => old && {
              ...old,
              questions: r.questions,
              report: { ...old.report, ...addReported(old.report, r), linked: addLinked(old.report.linked, r.linked), trashed: old.report.trashed + r.trashed, trashedLetters: [...(old.report.trashedLetters ?? []), ...(r.trashedLetters ?? [])], problems: [...old.report.problems, ...r.problems] },
            });
          }}
        />
      ))}
      <Report title={tr('Что сделано', 'What was done')} r={report} />
      {previous && <Report title={tr('Прошлая обработка', 'The last time there was something to do')} r={previous} />}
    </div>
  );
}

function progressText({ step, done, total }: MailProgress): string {
  const of = total ? `: ${tr(`готово ${done} из ${total}`, `${done} of ${total} done`)}` : '';
  return {
    list: tr('Получаю список писем из Gmail…', 'Getting the list of letters from Gmail…'),
    choose: tr('Отбираю письма о работе…', 'Choosing the letters about work…'),
    read: `${tr('Читаю переписки', 'Reading the conversations')}${of}`,
    judge: `${tr('Сопоставляю с вакансиями', 'Matching with the vacancies')}${of}`,
    trash: tr('Ставлю ярлык «B Work», убираю в корзину автоответы и отказы…', 'Labelling “B Work”, moving receipts and refusals to the trash…'),
  }[step];
}

/** Asks the companion how far it is. An answer that does not come changes nothing: the check itself says what is wrong. */
function Checking() {
  const [progress, setProgress] = useState<MailProgress | null>(null);
  useEffect(() => {
    let closed = false;
    let timer: ReturnType<typeof setTimeout>;
    const next = async () => {
      const p = await loadSettings().then(mailProgress);
      if (closed) return;
      if (p) setProgress(p);
      timer = setTimeout(next, 1000);
    };
    void next();
    return () => {
      closed = true;
      clearTimeout(timer);
    };
  }, []);
  return (
    <div className="loading">
      {/* The time is of the check, which another panel may have begun. */}
      <Progress text={progress ? progressText(progress) : tr('Проверяю почту в Gmail…', 'Checking Gmail…')} share={progress?.share} startedAt={progress?.startedAt} />
      <p className="muted small">{tr('Панель можно закрыть: проверка продолжится.', 'The panel can be closed: the check goes on.')}</p>
    </div>
  );
}

function Report({ title, r }: { title: string; r: MailReport }) {
  const marked = (kind: MailRef['kind']) => r.linked.filter((l) => l.marked && l.letter.kind === kind).length;
  const facts: [string, number][] = [
    [tr('Новых писем', 'New letters'), r.found],
    [tr('Рассылки вакансий, пропущены', 'Lists of jobs, skipped'), r.digests],
    [tr('Не о работе, не открывались', 'Not about work, not opened'), r.notWork],
    [tr('Прочитано переписок', 'Conversations read'), r.read],
    [tr('Сохранено или обновлено писем в папках вакансий', 'Letters saved or updated in the vacancy folders'), r.linked.length],
    [tr('Новых отметок «❌ отказ»', 'New “❌ rejected” marks'), marked('rejected')],
    [tr('Новых отметок «🎤 собес»', 'New “🎤 interview” marks'), marked('interview')],
    [tr('Новых отметок «📨 отклик отправлен» по письмам, отказам и собесам', 'New “📨 sent” marks by letters, refusals and interviews'), r.sentMarked?.length ?? 0],
    [tr('Убрано в корзину Gmail 🗑', 'Moved to the trash in Gmail 🗑'), r.trashed],
    [tr('Ярлык «B Work» поставлен на письма', 'Letters labelled “B Work”'), r.labeled ?? 0],
    [tr('Новых адресов вакансий', 'New addresses of vacancies'), (r.newEmails ?? []).reduce((n, x) => n + x.addresses.length, 0)],
    [tr('Писем с предложением работы, в очередь «Разобрать Hirify»', 'Letters offering a job, to the queue "Go through Hirify"'), r.offers?.length ?? 0],
  ];
  return (
    <section>
      <h3>{title} · {fmtDate(r.at)}</h3>
      {r.problems.length > 0 && (
        <div className="banner warn small">
          {r.problems.map((p, i) => <div key={i}>{p}</div>)}
          <CopyForClaude />
        </div>
      )}
      {r.found || r.linked.length || r.trashed || r.labeled || r.sentMarked?.length || r.newEmails?.length || r.offers?.length ? (
        <ul className="small facts">
          {facts.filter(([, n], i) => i === 0 || n > 0).map(([label, n]) => <li key={label}>{label}: <b>{n}</b></li>)}
        </ul>
      ) : (
        !r.problems.length && <div className="muted small">{tr('Новых писем нет.', 'No new letters.')}</div>
      )}
      {r.linked.map(({ application, company, title, letter, marked }) => (
        <div key={letter.id} className="item">
          <div><ApplicationLink id={application}>{company} · {title}</ApplicationLink>{marked && <b> · {tr('статус обновлён', 'status updated')}</b>}</div>
          <Letters mail={[letter]} />
        </div>
      ))}
      {(r.offers?.length ?? 0) > 0 && (
        <details className="small" open>
          <summary>
            {tr('Предложения работы: в очереди «Разобрать Hirify» на панели', 'Job offers: in the queue "Go through Hirify" of the dashboard')}: {r.offers!.length}{' '}
            <button className="linklike" onClick={() => void browser.tabs.create({ url: browser.runtime.getURL('/hirify.html') })}>{tr('Разобрать', 'Go through')}</button>
          </summary>
          <Letters mail={r.offers!} />
        </details>
      )}
      {(r.sentMarked?.length ?? 0) > 0 && (
        <details className="small" open>
          <summary>{tr('Отмечено «📨 отклик отправлен» по письмам', 'Marked “📨 sent” by the letters')}: {r.sentMarked!.length}</summary>
          {r.sentMarked!.map((x) => (
            <div key={x.application}>
              <ApplicationLink id={x.application}>{x.company} · {x.title}</ApplicationLink>
              <span className="muted"> · {tr('дата первого такого письма', 'the date of the first such letter')} {fmtDate(x.at)}</span>
            </div>
          ))}
        </details>
      )}
      {(r.newEmails?.length ?? 0) > 0 && (
        <details className="small" open>
          <summary>{tr('Новые адреса вакансий (письма с них привязываются к вакансии)', 'New addresses of vacancies (letters from them are linked to the vacancy)')}: {r.newEmails!.reduce((n, x) => n + x.addresses.length, 0)}</summary>
          {r.newEmails!.map((x) => (
            <div key={x.application}>
              <ApplicationLink id={x.application}>{x.company} · {x.title}</ApplicationLink>: {x.addresses.join(', ')}
            </div>
          ))}
        </details>
      )}
      {(r.trashedLetters?.length ?? 0) > 0 && (
        <details className="small" open>
          <summary>{tr('Убраны в корзину Gmail 🗑', 'Moved to the trash in Gmail 🗑')}: {r.trashedLetters!.length}</summary>
          <Letters mail={r.trashedLetters!} />
        </details>
      )}
      {(r.labeledLetters?.length ?? 0) > 0 && (
        <details className="small" open>
          <summary>{tr('С ярлыком «B Work»', 'Labelled “B Work”')}: {r.labeledLetters!.length}</summary>
          <Letters mail={r.labeledLetters!} />
        </details>
      )}
      {r.unlinked.length > 0 && (
        <details className="small" open>
          <summary>{tr('Прочитано, но не об этих вакансиях', 'Read, but not about these vacancies')}: {r.unlinked.length}</summary>
          <Letters mail={r.unlinked} />
        </details>
      )}
      {r.costUsd != null && r.costUsd > 0 && <div className="muted small">≈{usd(r.costUsd)}</div>}
    </section>
  );
}

/** Also on the dashboard and on the vacancy's page. */
export function Question({ q, onAnswer }: { q: MailQuestion; onAnswer: (r: MailAnswer<Application>) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const answer = async (yes: boolean) => {
    setBusy(true);
    setError('');
    try {
      onAnswer(await answerMail(await loadSettings(), q.id, yes));
    } catch (e) {
      void logProblem('mail question not answered', e);
      setError(messageOf(e));
      setBusy(false);
    }
  };
  const kinds = [...new Set(q.letters.map((l) => l.kind).filter((k) => k !== 'other'))].map(mailKindLabel).join(', ');
  // As the companion's toTrash: a receipt that is the whole thread and asks for nothing, a refusal not the user's; never a Telegram message.
  const toTrash = (!q.linked && q.letters.length === 1 && q.letters[0]!.kind === 'received' && q.letters[0]!.asks === false && !inTelegram(q.letters[0]!.id)) || q.letters.some((l) => l.kind === 'rejected' && writerOf(l) !== 'me' && !inTelegram(l.id));
  return (
    <div className="item">
      <div>
        {q.linked ? tr('Верно, что это', 'Is this') : tr('Это об этой вакансии?', 'Is it about this vacancy?')} <b>{q.linked && `${kinds}? `}</b>
        <ApplicationLink id={q.application}>{q.company} · {q.title}</ApplicationLink>
        {!q.linked && kinds && <b> · {kinds}</b>}
      </div>
      <Letters mail={q.letters} />
      <div className="row">
        <button className="primary" disabled={busy} title={toTrash ? tr('Сохранить письмо в папку вакансии, а в Gmail убрать в корзину (автоответ или отказ)', 'Save the letter to the vacancy folder and move it to the trash in Gmail (a receipt or a refusal)') : undefined} onClick={() => answer(true)}>
          {tr('Да', 'Yes')}{toTrash && ' 🗑'}
        </button>
        <button disabled={busy} onClick={() => answer(false)}>{tr('Нет', 'No')}</button>
        {busy && <span className="spinner-inline" role="status" />}
        {error && <span className="muted small">{error}</span>}
      </div>
    </div>
  );
}
