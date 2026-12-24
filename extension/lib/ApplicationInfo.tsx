// What the panel and the page of a saved vacancy both show about an application.
import { type ReactNode, useState } from 'react';
import type { SentBefore } from '../../shared/company.ts';
import { locale, tr } from '../../shared/i18n.ts';
import { type MailRef, mailKindLabel } from '../../shared/mail.ts';
import type { ApplicationStatus, Markable } from '../../shared/marks.ts';
import { logProblem } from './problems.ts';

export const vacancyPage = (id: string) => `${browser.runtime.getURL('/vacancy.html')}?id=${encodeURIComponent(id)}`;

/** Opens the page of a saved vacancy and its application in a window of its own, to compare it with this one. */
export function ApplicationLink({ id, children }: { id: string; children: ReactNode }) {
  return (
    <a
      href="#"
      title={tr('Открыть вакансию и отклик в новом окне', 'Open the vacancy and the application in a new window')}
      onClick={(e) => {
        e.preventDefault();
        browser.windows
          .create({ url: vacancyPage(id), type: 'popup', width: 900, height: 900 })
          .catch((err) => {
            void logProblem('application page not opened in a window', err, { sessionId: id });
            return browser.tabs.create({ url: vacancyPage(id) });
          });
      }}
    >
      {children}
    </a>
  );
}

export const fmtDate = (iso?: string, year?: 'numeric') =>
  iso ? new Date(iso).toLocaleString(locale(), { year, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';

/** A time as <input type="datetime-local"> shows it: in the browser's own time. */
export const inputTime = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

/** `noFolder`: a vacancy with letters only has no resume to speak of. */
export const statusLabel = (st: ApplicationStatus, noFolder?: true): string =>
  noFolder && st !== 'applied' ? tr('резюме ещё нет', 'no resume yet') : ({
    prepared: tr('резюме подготовлено', 'resume prepared'),
    ready: tr('резюме готово к отправке', 'resume ready to send'),
    applied: tr('отклик отправлен', 'application sent'),
  })[st];

/** What the company answered, after the status. */
export const answerLabel = (a: Partial<Pick<Markable, 'interviewAt' | 'rejectedAt'>>): string =>
  (['interview', 'rejected'] as const)
    .filter((k) => a[`${k}At`])
    .map((k) => ` · ${mailKindLabel(k)}`)
    .join('');

/** The letter in Gmail, by a link when it has one. */
export function GmailLink({ m, children }: { m: Pick<MailRef, 'url'> & Pick<Partial<MailRef>, 'trash'>; children: ReactNode }) {
  return (
    <>
      {/^https:\/\/(?:mail\.google\.com|t\.me|web\.telegram\.org)\//.test(m.url) ? <a href={m.url} target="_blank" rel="noreferrer">{children}</a> : children}
      {m.trash && m.trash !== 'wanted' && <span title={tr('Сохранено в папке вакансии, в Gmail убрано в корзину', 'Saved in the vacancy folder, moved to the trash in Gmail')}> 🗑</span>}
    </>
  );
}

/** Letters with links to Gmail. */
export function Letters({ mail }: { mail: (Pick<MailRef, 'id' | 'url' | 'date' | 'from' | 'subject' | 'kind'> & Pick<Partial<MailRef>, 'trash' | 'meeting' | 'asks'>)[] }) {
  return (
    <>
      {mail.map((m) => (
        <div key={m.id} className="small letter" title={m.from}>
          {fmtDate(m.date)} · {mailKindLabel(m.kind)} ·{' '}
          <GmailLink m={m}>{m.subject || m.from}</GmailLink>
          {m.meeting?.unsure && <span title={UNSURE_HINT()}> ⚠</span>}
          {m.asks && <b className="no" title={tr('Письмо ждёт вашего шага: ответа, ссылки, опросника или теста', 'The letter waits for your step: an answer, a link, a questionnaire or a test')}> ❗</b>}
        </div>
      ))}
    </>
  );
}

export const UNSURE_HINT = () => tr('Что письмо говорит о собесе, неясно: проверьте его в хронологии вакансии', 'What the letter says of an interview is not clear: check it in the vacancy’s timeline');

/** A path copied by a click on any part of it. */
export function CopyPath({ path, label }: { path: string; /** Shown instead of the path, which goes to the tooltip. */ label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="copypath"
      title={label ? `${tr('Скопировать путь', 'Copy the path')}: ${path}` : tr('Скопировать путь', 'Copy the path')}
      onClick={async () => {
        await navigator.clipboard.writeText(path);
        setDone(true);
        setTimeout(() => setDone(false), 1500);
      }}
    >
      {label ?? path} <span className={done ? 'yes' : undefined}>{done ? `✓ ${tr('Скопировано', 'Copied')}` : '📋'}</span>
    </button>
  );
}

/** What was changed in a resume already sent, against its template: the next one to the same company should agree with it. */
export function ResumeChanges({ resume }: { resume: NonNullable<SentBefore['resume']> }) {
  if ('problem' in resume) return <div className="small">{tr('Правки резюме', 'Resume changes')}: {resume.problem}.</div>;
  const { master, changes, masterChanged } = resume;
  if (!changes.length) return <div className="small">{tr(`Резюме без отличий от шаблона ${master}`, `The resume does not differ from the template ${master}`)}.</div>;
  return (
    <div className="small">
      {tr(`Отличия резюме от шаблона ${master}`, `Resume changes against the template ${master}`)}:
      <ul className="cvdiff">
        {changes.map((c, i) => (
          <li key={i}>
            <span className="where">{c.where}: </span>
            {c.parts.map((p, k) => (p.kind === 'removed' ? <del key={k}>{p.text}</del> : p.kind === 'added' ? <ins key={k}>{p.text}</ins> : <span key={k}>{p.text}</span>))}
          </li>
        ))}
      </ul>
      {masterChanged && tr('Шаблон изменили уже после создания этой копии, часть отличий может быть из-за этого.', 'The template was edited after this copy was made; some of the changes may come from that.')}
    </div>
  );
}
