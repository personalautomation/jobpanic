import { type ReactNode, useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import type { FoundThread, MailAnswer, MailSearch } from '../../../shared/mail.ts';
import { ApplicationLink, GmailLink, fmtDate } from '../../lib/ApplicationInfo.tsx';
import { useAction } from '../../lib/action.ts';
import { type Application, changeLink, searchMail } from '../../lib/companion.ts';
import { Progress } from '../../lib/Progress.tsx';
import { logProblem } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';

export type OnLinked = (r: MailAnswer<Application>) => Promise<void>;

/** Folded under its summary; `bare` (a tool of the vacancy page's toolbar, opened by its button): only what it holds. */
function Box({ bare, children }: { bare?: boolean; children: ReactNode }) {
  if (bare) return <div className="link-letters">{children}</div>;
  return (
    <details className="link-letters">
      <summary><span className="q">✉ {tr('Привязать письмо', 'Link a letter')}</span></summary>
      {children}
    </details>
  );
}

/** Finds conversations in Gmail and links the chosen ones to this vacancy. `ids`: what the vacancy is known by. */
export function LinkLetters({ id, ids, company, onLinked, bare }: { id: string; ids: string[]; company: string; onLinked: OnLinked; bare?: boolean }) {
  const [query, setQuery] = useState(company);
  const [found, setFound] = useState<MailSearch | null>(null);
  const [startedAt, setStartedAt] = useState('');
  const { busy, error, run } = useAction(id);
  const search = () =>
    run('mail not searched', async () => {
      if (!query.trim()) return;
      setFound(null);
      setStartedAt(new Date().toISOString());
      const r = await searchMail(await loadSettings(), query);
      // Its text can name letters.
      if (r.problem) void logProblem('mail search: Gmail gave nothing', new Error('see the page'), { sessionId: id });
      setFound(r);
    });
  return (
    <Box bare={bare}>
      <form className="search" onSubmit={(e) => (e.preventDefault(), void search())}>
        <input value={query} maxLength={200} aria-label={tr('Что искать в Gmail', 'What to look for in Gmail')} onChange={(e) => setQuery(e.target.value)} />
        <button className="primary" disabled={busy || !query.trim()}>{tr('Найти', 'Find')}</button>
      </form>
      <div className="muted small">
        {tr(
          'Компания, отправитель или слова из письма. Работают и операторы Gmail, например from:anna@company.com или subject:interview. К вакансии привязывается вся переписка. Автоответ «резюме получено» после сохранения уйдёт в корзину Gmail, как при обычной проверке.',
          'The company, the sender or words of the letter. Gmail’s operators work too, such as from:anna@company.com or subject:interview. The whole conversation is linked. An automatic “application received” is saved and then moved to the trash in Gmail, as in a usual check.',
        )}
      </div>
      {busy && <div className="loading small"><Progress text={tr('Ищу в Gmail, обычно около 10 секунд…', 'Searching Gmail, usually about 10 seconds…')} startedAt={startedAt} /></div>}
      {error && <div className="error-text small">{error}</div>}
      {found?.problem && <div className="banner warn small">{tr('Поиск в Gmail не удался, показаны только сохранённые письма', 'The search in Gmail failed, only saved letters are shown')}: {found.problem}</div>}
      {found && !found.threads.length && <div className="muted">{tr('Ничего не найдено.', 'Nothing was found.')}</div>}
      {found?.threads.map((t) => (
        <Thread
          key={t.threadId}
          id={id}
          t={t}
          here={!!t.linked && ids.includes(t.linked.application)}
          onLinked={async (r) => {
            setFound((f) => f && { ...f, threads: f.threads.map((x) => (x === t ? { ...x, linked: { application: id, company, title: '' } } : x)) });
            await onLinked(r);
          }}
        />
      ))}
    </Box>
  );
}

function Thread({ id, t, here, onLinked }: { id: string; t: FoundThread; here: boolean; onLinked: OnLinked }) {
  const { busy, error, run } = useAction(id);
  return (
    <div className="found">
      <div>
        <GmailLink m={t}>{t.subject || t.from}</GmailLink>
        <div className="muted small">
          {t.from}{t.date && ` · ${fmtDate(t.date, 'numeric')}`}{t.letters > 1 && ` · ${tr('писем', 'letters')}: ${t.letters}`}
        </div>
        {t.linked && !here && (
          <div className="small">{tr('Сейчас привязано к', 'Now linked to')}: <ApplicationLink id={t.linked.application}>{t.linked.company} · {t.linked.title}</ApplicationLink></div>
        )}
        {error && <div className="error-text small">{error}</div>}
      </div>
      {here ? (
        <span className="muted small">✓ {tr('уже здесь', 'already here')}</span>
      ) : (
        <button disabled={busy} onClick={() => run('letter not linked', async () => onLinked(await changeLink(await loadSettings(), 'link', id, t.threadId)))}>
          {busy ? <span className="spinner-inline" role="status" /> : t.linked ? tr('Перенести сюда', 'Move here') : tr('Привязать', 'Link')}
        </button>
      )}
    </div>
  );
}

/** The whole conversation: a letter alone would come back with the next one. */
export function Unlink({ id, threadId, letters, onLinked }: { id: string; threadId: string; letters: number; onLinked: OnLinked }) {
  const [asked, setAsked] = useState(false);
  const { busy, error, run } = useAction(id);
  return (
    <>
      {asked ? (
        <>
          <span className="muted">
            {letters > 1 ? tr(`Отвязать всю переписку (писем: ${letters})?`, `Unlink the whole conversation (letters: ${letters})?`) : tr('Отвязать письмо?', 'Unlink the letter?')}{' '}
            {tr('Отметка из него снимется, текст сохранится.', 'Its mark is removed, its text is kept.')}
          </span>
          <button className="linklike" disabled={busy} onClick={() => run('letter not unlinked', async () => onLinked(await changeLink(await loadSettings(), 'unlink', id, threadId)))}>{tr('Да, отвязать', 'Yes, unlink')}</button>
          <button className="linklike" disabled={busy} onClick={() => setAsked(false)}>{tr('Нет', 'No')}</button>
        </>
      ) : (
        <button className="linklike" onClick={() => setAsked(true)}>{tr('Отвязать', 'Unlink')}</button>
      )}
      {busy && <span className="spinner-inline" role="status" />}
      {error && <span className="error-text">{error}</span>}
    </>
  );
}
