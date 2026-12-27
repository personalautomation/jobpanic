import { useEffect, useRef, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import type { MailThread } from '../../shared/mail.ts';
import type { EmailContact, EmailDraft, TelegramContact, TelegramSent, TelegramThread } from '../../shared/telegram.ts';
import { messageOf } from '../../shared/problems.ts';
import { hostOf, onCompanySite } from '../../shared/urls.ts';
import { backAfterSent } from './hirify-back.ts';
import { useAction } from './action.ts';
import { fmtDate } from './ApplicationInfo.tsx';
import { type Application, addAddress, emailDraft, emailSend, emailWith, telegramContacts, telegramSend } from './companion.ts';
import { storeApplication } from './engine-client.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';
import { useTelegramThreads } from './TelegramThreads.tsx';

/** This sending went to this contact. */
const isTo = (s: TelegramSent, c: TelegramContact) => s.to.toLowerCase() === `@${c.username}`.toLowerCase();

/** A copy of the ticked ones, with `key` ticked or not. */
const toggled = (set: Set<string>, key: string, on: boolean): Set<string> => {
  const next = new Set(set);
  if (on) next.add(key);
  else next.delete(key);
  return next;
};

/**
 * The correspondence there is already with these people (usernames), whatever vacancy it was about: the latest messages, the
 * newest in sight. Nothing when there is none. Read again after a sending (`sent`). Reading only: no "read" marks.
 */
function Correspondence({ sessionId, people, sent }: { sessionId: string; people: string[]; sent: number }) {
  const { threads, error, loading } = useTelegramThreads(sessionId, `${people.join(' ')} ${sent}`, people);
  return (
    <>
      {loading && !threads.length && <div className="muted small">{tr('Читаю переписку в Telegram…', 'Reading the correspondence in Telegram…')}</div>}
      {error && <div className="muted small">{tr('Переписка не прочитана', 'The correspondence was not read')}: {error}</div>}
      {threads.map((t) => (t.error
        ? <div key={t.username} className="muted small">{tr('Переписка не прочитана', 'The correspondence was not read')}: {t.title}: {t.error}</div>
        : t.messages.length > 0 && <Chat key={`${t.username} ${t.messages.at(-1)!.id}`} thread={t} />))}
    </>
  );
}

/** The application has no link to the vacancy in the company's own system (the user's rule, 2026-12-26: always one): said, and one is taken here. */
function CompanyLink({ sessionId, link, onAdded }: { sessionId: string; link: string; onAdded: () => Promise<void> }) {
  const [url, setUrl] = useState('');
  const { busy, error, run } = useAction(sessionId);
  const add = () => run('company link not added', async () => {
    const given = url.trim();
    if (!onCompanySite(given)) throw new Error(tr('Это не похоже на страницу одной вакансии на сайте компании.', 'This does not look like the page of one vacancy on the company’s site.'));
    const { application } = await addAddress(await loadSettings(), sessionId, given);
    if (application) await storeApplication(application);
    await onAdded();
  });
  return (
    <div className="banner warn small">
      ⚠ {link
        ? <>{tr('Нет ссылки на вакансию на сайте компании, в отклике будет', 'No link to the vacancy on the company’s site, the application will have')} <a href={link} target="_blank" rel="noreferrer">{hostOf(link)}</a>.</>
        : tr('В отклике не будет ссылки на вакансию.', 'The application will have no link to the vacancy.')}
      <form className="row" onSubmit={(e) => (e.preventDefault(), void add())}>
        <input type="url" value={url} disabled={busy} placeholder={tr('Ссылка на вакансию на сайте компании', 'The vacancy’s link on the company’s site')} onChange={(e) => setUrl(e.target.value)} />
        <button disabled={busy || !url.trim()}>{tr('Добавить', 'Add')}</button>
      </form>
      {error && <div>{error}</div>}
    </div>
  );
}

/** The letters there are already with the vacancy's addresses: a warning when this very letter was answered, then each thread, the newest first. */
function Letters({ sessionId }: { sessionId: string }) {
  const [threads, setThreads] = useState<MailThread[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let live = true;
    setThreads(null);
    setError('');
    void loadSettings().then((s) => emailWith(s, sessionId)).then((r) => live && setThreads(r.threads), (e) => {
      void logProblem('letters with the address not read', e, { sessionId });
      if (live) setError(messageOf(e));
    });
    return () => void (live = false);
  }, [sessionId]);
  if (error) return <div className="muted small">{tr('Переписка не прочитана', 'The correspondence was not read')}: {error}</div>;
  if (!threads) return <div className="muted small">{tr('Ищу прошлую переписку в Gmail…', 'Looking for earlier letters in Gmail…')}</div>;
  if (!threads.length) return <div className="muted small">{tr('Раньше с этим адресом не переписывались.', 'No earlier letters with this address.')}</div>;
  const answered = threads.find((t) => t.answeredAt);
  const unknown = !answered && threads.some((t) => t.offer && t.more);
  return (
    <div className="small">
      {answered && <div className="banner warn">⚠ {tr('На это письмо вы уже отвечали', 'You have answered this letter already')}: {fmtDate(answered.answeredAt, 'numeric')}</div>}
      {unknown && <div className="banner warn">⚠ {tr('Ветка длинная, видны не все письма: проверьте в Gmail, не отвечали ли вы уже', 'A long thread, not all its letters are here: check in Gmail whether you have answered already')}</div>}
      <div className="muted">{tr('Переписка с этим адресом', 'Letters with this address')}: {threads.length}</div>
      {threads.map((t) => (
        <details key={t.id} open={t.offer}>
          <summary>{fmtDate(t.letters.at(-1)!.at, 'numeric')} · {t.subject}{t.letters.some((l) => l.out) && ` · ↩ ${tr('вы отвечали', 'you answered')}`}</summary>
          {t.letters.map((l) => <Message key={l.id} out={l.out} from={l.from} at={l.at} text={l.text} />)}
          {t.more && <div className="muted">{tr('Здесь не все письма ветки.', 'Not all of the thread’s letters are here.')}</div>}
          <a href={t.url} target="_blank" rel="noreferrer">{tr('Открыть в Gmail', 'Open in Gmail')}</a>
        </details>
      ))}
    </div>
  );
}

/** One letter or Telegram message. */
function Message({ out, from, at, text }: { out?: boolean; from: string; at: string; text: string }) {
  return (
    <div className={`tg-message ${out ? 'out' : 'in'}`}>
      <div className="muted">{out ? tr('вы', 'you') : from} · {fmtDate(at, 'numeric')}</div>
      <div className="text">{text}</div>
    </div>
  );
}

/** One chat, at its newest message (`.tg-chat` is a reversed column: it stands at its end by itself; a new message makes it anew: its key). */
function Chat({ thread }: { thread: TelegramThread }) {
  return (
    <div className="small">
      <div className="muted">{tr('Переписка', 'Correspondence')}: {thread.title}</div>
      <div className="tg-chat">
        <div>
          {thread.messages.map((m) => <Message key={m.id} out={m.out} from={m.from || thread.title} at={m.at} text={m.text} />)}
        </div>
      </div>
    </div>
  );
}

/**
 * "Send" in Telegram, once the changes of the resume are accepted: the resume with its caption, from the user's own
 * account, to the vacancy's Telegram contacts the user ticks (private accounts for the application are ticked at first;
 * a channel, or a contact already sent to, cannot be ticked). One that went out marks the application as sent; one
 * Telegram did not confirm is shown so, for the user to check the chat.
 */
export function TelegramSend({ sessionId, onChange }: { sessionId: string; onChange: (a: Application) => void }) {
  const [contacts, setContacts] = useState<TelegramContact[] | null>(null);
  const [telegramError, setTelegramError] = useState('');
  const [sent, setSent] = useState<TelegramSent[]>([]);
  const [text, setText] = useState('');
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const [failed, setFailed] = useState<{ to: string; error: string }[]>([]);
  const [error, setError] = useState('');
  const { busy, error: sendError, run } = useAction(sessionId);
  const [emails, setEmails] = useState<EmailContact[]>([]);
  const [drafts, setDrafts] = useState<EmailDraft[]>([]);
  const [letter, setLetter] = useState('');
  const [mailTicked, setMailTicked] = useState<Set<string>>(new Set());
  const [link, setLink] = useState('');
  /** The vacancy's title in the caption: a link in the message, so here too (the user's request, 2026-12-27). */
  const [titleLink, setTitleLink] = useState<{ offset: number; length: number; url: string }>();
  const mail = useAction(sessionId);
  const [mailing, setMailing] = useState<'draft' | 'send'>('draft');
  // The user may go to another vacancy while it is being sent: a failure is then told by a dialog, there is no place for it here.
  const gone = useRef(false);
  useEffect(() => {
    gone.current = false;
    return () => void (gone.current = true);
  }, []);
  /** `what` failed, of the message `shown` (it names the position). */
  const tell = (what: string, shown: string, why: string) => alert(`⚠ ${what}\n\n${shown}\n\n${why}`);
  const inTelegram = tr('Отклик в Telegram: ошибка', 'The application in Telegram: an error');
  /** Telegram's and the e-mail's work under way: the tab goes back to the Hirify window with the last one, so that its failure has a place. */
  const working = useRef(0);
  const back = (app: Application) => void (app.status === 'applied' && working.current === 1 && backAfterSent());
  const telling = (what: string, shown: string, job: () => Promise<void>) => () => {
    working.current++;
    return job().catch((e) => {
      if (gone.current) tell(what, shown, messageOf(e));
      throw e;
    }).finally(() => void working.current--);
  };

  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const r = await telegramContacts(await loadSettings(), sessionId);
        if (!live) return;
        setContacts(r.contacts);
        setTelegramError(r.telegramError);
        setSent(r.sent);
        setText(r.caption);
        setTitleLink(r.captionLink);
        setTicked(new Set(r.contacts.filter((c) => c.apply && c.chat === 'private' && !r.sent.some((s) => isTo(s, c))).map((c) => c.username)));
        setEmails(r.emails);
        setDrafts(r.drafts);
        setLetter(r.letter);
        setLink(r.link);
        const drafted = new Set(r.drafts.flatMap((d) => d.to));
        setMailTicked(new Set(r.emails.filter((m) => !drafted.has(m.address)).map((m) => m.address)));
      } catch (e) {
        void logProblem('telegram contacts not read', e, { sessionId });
        if (live) setError(messageOf(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [sessionId]);

  /** Only the texts: who is ticked stays. */
  const relinked = async () => {
    const r = await telegramContacts(await loadSettings(), sessionId);
    setText(r.caption);
    setTitleLink(r.captionLink);
    setLetter(r.letter);
    setLink(r.link);
  };

  if (error && !contacts) return <div className="muted small">{tr('Контакты для отклика', 'Contacts for the application')}: {error}</div>;
  // A letter sent: nothing more is offered by e-mail, only the letter (the user's decision, 2026-12-17; the companion
  // refuses a second letter to an address too).
  const mailed = drafts.some((d) => d.sent);
  if (!contacts?.length && !emails.length && !mailed) return null;
  // A confirmed sending wins over an unconfirmed one before it.
  const sentTo = (c: TelegramContact) => {
    const mine = sent.filter((s) => isTo(s, c));
    return mine.find((s) => !s.unconfirmed) ?? mine[0];
  };
  const kind = (c: TelegramContact) =>
    c.chat === 'group' ? tr('группа', 'group')
    : c.chat === 'channel' ? tr('канал, не для откликов', 'channel, not for applications')
    : c.chat === 'missing' ? tr('такого имени в Telegram нет', 'no such name in Telegram')
    : c.chat === 'unknown' && !telegramError ? tr('не удалось проверить', 'could not be checked')
    : '';
  const send = () =>
    run('telegram application not sent', telling(inTelegram, text, async () => {
      setFailed([]);
      const r = await telegramSend(await loadSettings(), sessionId, [...ticked]);
      setSent((s) => [...s, ...r.sent]);
      setFailed(r.failed);
      setTicked(new Set());
      // Sent to some of them: the Hirify window goes on to the next vacancy by itself (`onChange`), so it is told before that.
      const leaves = gone.current || r.application?.status === 'applied';
      const unsure = leaves ? r.sent.filter((s) => s.unconfirmed).map((s) => `${s.to}: ${tr('не подтверждено, проверьте чат', 'not confirmed, check the chat')}`) : [];
      if (unsure.length || (r.failed.length && (gone.current || r.sent.length))) tell(r.failed.length ? inTelegram : tr('Отклик в Telegram: отправлен не всем наверняка', 'The application in Telegram: not surely sent to all'), text, [...r.failed.map((f) => `${f.to}: ${f.error}`), ...unsure].join('\n'));
      if (!r.sent.length) return; // nothing changed: the Hirify window stays here, with the error
      await storeApplication(r.application);
      onChange(r.application);
      back(r.application);
    }));
  const draft = (how: 'draft' | 'send') => {
    setMailing(how);
    const what = how === 'send' ? tr('Письмо с откликом: ошибка', 'The letter with the application: an error') : tr('Черновик в Gmail: ошибка', 'The Gmail draft: an error');
    return mail.run(how === 'send' ? 'email not sent' : 'email draft not made', telling(what, letter, async () => {
      const s = await loadSettings();
      if (how === 'send') {
        const r = await emailSend(s, sessionId, [...mailTicked]);
        setDrafts((d) => [...d, r.draft]);
        await storeApplication(r.application);
        onChange(r.application);
        back(r.application);
      } else {
        const r = await emailDraft(s, sessionId, [...mailTicked]);
        setDrafts((d) => [...d, r.draft]);
      }
      setMailTicked(new Set());
    }));
  };
  const linkPart = !mailed && !sent.length && !onCompanySite(link) && <CompanyLink sessionId={sessionId} link={link} onAdded={relinked} />;
  const drafted = new Set(drafts.flatMap((d) => d.to));
  // A letter sent is said even when the connector gave no link to it.
  const letters = drafts.filter((d) => (mailed ? d.sent : d.url)).map((d) => <div key={d.draftId} className="small">{d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.sent ? `📨 ${tr('Открыть отправленное письмо', 'Open the letter sent')}` : `✉ ${tr('Открыть черновик', 'Open the draft')}`}</a> : `📨 ${tr('Письмо отправлено', 'Letter sent')}`} · {d.to.join(', ')}{!d.sent && d.link !== undefined && d.link !== link && <span className="no"> ⚠ {d.link ? tr('в черновике другая ссылка на вакансию', 'the draft has another link to the vacancy') : tr('в черновике нет ссылки на вакансию', 'the draft has no link to the vacancy')}</span>}</div>);
  const emailPart = mailed ? <div className="telegram-send">{letters}</div> : emails.length > 0 && (
    <div className="telegram-send">
      <div className="row">
        <button className="primary" disabled={mail.busy || !mailTicked.size} onClick={() => void draft('draft')} title={tr('Создать в Gmail черновик письма с резюме отмеченным адресам. Отправляете его вы сами.', 'Make a Gmail draft with the resume to the ticked addresses. You send it yourself.')}>
          {mail.busy && mailing === 'draft' ? tr('Создаю черновик…', 'Making the draft…') : `✉ ${tr('Черновик в Gmail', 'Draft in Gmail')}`}
        </button>
        <button className="primary" disabled={mail.busy || !mailTicked.size} onClick={() => void draft('send')} title={tr('Сразу отправить это письмо с резюме отмеченным адресам. Отменить нельзя; отклик отметится отправленным.', 'Send this letter with the resume to the ticked addresses at once. It cannot be taken back; the application is marked sent.')}>
          {mail.busy && mailing === 'send' ? tr('Отправляю…', 'Sending…') : `📨 ${tr('Отправить', 'Send')}`}
        </button>
      </div>
      {emails.map((m) => (
        <label key={m.address} className="small" title={m.quote}>
          <input
            type="checkbox"
            disabled={mail.busy}
            checked={mailTicked.has(m.address)}
            onChange={(e) => setMailTicked((t) => toggled(t, m.address, e.target.checked))}
          />{' '}
          {m.address}
          {drafted.has(m.address) && ` ✓ ${tr('черновик есть', 'drafted')}`}
        </label>
      ))}
      {letters}
      <pre className="caption small">{letter}</pre>
      <Letters sessionId={sessionId} />
      {mail.error && <div className="no small">⚠ {mail.error}</div>}
    </div>
  );
  if (!contacts?.length) return <>{linkPart}{emailPart}</>;
  const people = contacts.filter((c) => c.chat === 'private').map((c) => c.username);
  return (
    <>
    {linkPart}
    {emailPart}
    <div className="telegram-send">
      <div className="row">
        <button className="primary" disabled={busy || !ticked.size} onClick={() => void send()} title={tr('Отправить резюме с этой подписью от вашего аккаунта Telegram отмеченным контактам', 'Send the resume with this caption from your Telegram account to the ticked contacts')}>
          {busy ? tr('Отправляю…', 'Sending…') : `✈ ${tr('Отправить в Telegram', 'Send in Telegram')}`}
        </button>
      </div>
      {telegramError && <div className="muted small">Telegram: {telegramError} {tr('Пока не видно, кто из контактов человек, группа или канал.', 'Until then it does not show which contacts are people, groups or channels.')}</div>}
      {contacts.map((c) => {
        const done = sentTo(c);
        const confirmed = !!done && !done.unconfirmed;
        return (
        <label key={c.username} className="small" title={c.quote}>
          <input
            type="checkbox"
            disabled={busy || confirmed || c.chat === 'channel'}
            checked={confirmed || ticked.has(c.username)}
            onChange={(e) => setTicked((t) => toggled(t, c.username, e.target.checked))}
          />{' '}
          <a href={`https://t.me/${c.username}`} target="_blank" rel="noreferrer">@{c.username}</a>
          {kind(c) && <span className="muted"> · {kind(c)}</span>}
          {done?.unconfirmed ? <span className="no"> ⚠ {tr('не подтверждено: проверьте чат; если не дошло, отметьте и отправьте ещё раз', 'not confirmed: check the chat; if it did not arrive, tick and send again')}</span>
            : done ? ` ✓ ${tr('отправлено', 'sent')}`
            : !c.apply && c.chat !== 'channel' && <span className="muted"> · {tr('не для откликов', 'not for applications')}</span>}
        </label>
        );
      })}
      <pre className="caption small">
        {titleLink
          ? <>{text.slice(0, titleLink.offset)}<a href={titleLink.url} title={titleLink.url} target="_blank" rel="noreferrer">{text.slice(titleLink.offset, titleLink.offset + titleLink.length)}</a>{text.slice(titleLink.offset + titleLink.length)}</>
          : text}
      </pre>
      {failed.map((f) => <div key={f.to} className="no small">⚠ {f.to}: {f.error}</div>)}
      {sendError && <div className="no small">⚠ {sendError}</div>}
      {people.length > 0 && <Correspondence sessionId={sessionId} people={people} sent={sent.length} />}
    </div>
    </>
  );
}
