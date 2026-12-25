import { useEffect, useRef, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import type { EmailContact, EmailDraft, TelegramContact, TelegramSent, TelegramThread } from '../../shared/telegram.ts';
import { messageOf } from '../../shared/problems.ts';
import { useAction } from './action.ts';
import { fmtDate } from './ApplicationInfo.tsx';
import { type Application, emailDraft, emailSend, telegramContacts, telegramSend, telegramWith } from './companion.ts';
import { storeApplication } from './engine-client.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';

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
  const [threads, setThreads] = useState<TelegramThread[] | null>(null);
  const [error, setError] = useState('');
  const names = people.join(' ');
  useEffect(() => {
    if (!names) return setThreads([]);
    let live = true;
    void (async () => {
      try {
        const r = await telegramWith(await loadSettings(), sessionId, names.split(' '));
        if (!live) return;
        setThreads(r.threads);
        setError('');
      } catch (e) {
        void logProblem('telegram correspondence not read', e, { sessionId });
        if (live) setError(messageOf(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [sessionId, names, sent]);
  return (
    <>
      {error && <div className="muted small">{tr('Переписка не прочитана', 'The correspondence was not read')}: {error}</div>}
      {names && !threads && !error && <div className="muted small">{tr('Читаю переписку в Telegram…', 'Reading the correspondence in Telegram…')}</div>}
      {threads?.map((t) => (t.error
        ? <div key={t.username} className="muted small">{tr('Переписка не прочитана', 'The correspondence was not read')}: {t.title}: {t.error}</div>
        : t.messages.length > 0 && <Chat key={`${t.username} ${t.messages.at(-1)!.id}`} thread={t} />))}
    </>
  );
}

/** One chat, at its newest message (`.tg-chat` is a reversed column: it stands at its end by itself; a new message makes it anew: its key). */
function Chat({ thread }: { thread: TelegramThread }) {
  return (
    <div className="small">
      <div className="muted">{tr('Переписка', 'Correspondence')}: {thread.title}</div>
      <div className="tg-chat">
        <div>
          {thread.messages.map((m) => (
            <div key={m.id} className={`tg-message ${m.out ? 'out' : 'in'}`}>
              <div className="muted">{m.out ? tr('вы', 'you') : m.from || thread.title} · {fmtDate(m.at, 'numeric')}</div>
              <div className="text">{m.text}</div>
            </div>
          ))}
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
  const telling = (what: string, shown: string, job: () => Promise<void>) => () => job().catch((e) => {
    if (gone.current) tell(what, shown, messageOf(e));
    throw e;
  });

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
        setTicked(new Set(r.contacts.filter((c) => c.apply && c.chat === 'private' && !r.sent.some((s) => isTo(s, c))).map((c) => c.username)));
        setEmails(r.emails);
        setDrafts(r.drafts);
        setLetter(r.letter);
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
      if (r.failed.length && (gone.current || r.sent.length)) tell(inTelegram, text, r.failed.map((f) => `${f.to}: ${f.error}`).join('\n'));
      if (!r.sent.length) return; // nothing changed: the Hirify window stays here, with the error
      void storeApplication(r.application);
      onChange(r.application);
    }));
  const draft = (how: 'draft' | 'send') => {
    setMailing(how);
    return mail.run(how === 'send' ? 'email not sent' : 'email draft not made', telling(how === 'send' ? tr('Письмо с откликом: ошибка', 'The letter with the application: an error') : tr('Черновик в Gmail: ошибка', 'The Gmail draft: an error'), letter, async () => {
      const s = await loadSettings();
      if (how === 'send') {
        const r = await emailSend(s, sessionId, [...mailTicked]);
        setDrafts((d) => [...d, r.draft]);
        void storeApplication(r.application);
        onChange(r.application);
      } else {
        const r = await emailDraft(s, sessionId, [...mailTicked]);
        setDrafts((d) => [...d, r.draft]);
      }
      setMailTicked(new Set());
    }));
  };
  const drafted = new Set(drafts.flatMap((d) => d.to));
  // A letter sent is said even when the connector gave no link to it.
  const letters = drafts.filter((d) => (mailed ? d.sent : d.url)).map((d) => <div key={d.draftId} className="small">{d.url ? <a href={d.url} target="_blank" rel="noreferrer">{d.sent ? `📨 ${tr('Открыть отправленное письмо', 'Open the letter sent')}` : `✉ ${tr('Открыть черновик', 'Open the draft')}`}</a> : `📨 ${tr('Письмо отправлено', 'Letter sent')}`} · {d.to.join(', ')}</div>);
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
      {mail.error && <div className="no small">⚠ {mail.error}</div>}
    </div>
  );
  if (!contacts?.length) return emailPart;
  return (
    <>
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
      <pre className="caption small">{text}</pre>
      {failed.map((f) => <div key={f.to} className="no small">⚠ {f.to}: {f.error}</div>)}
      {sendError && <div className="no small">⚠ {sendError}</div>}
      <Correspondence sessionId={sessionId} people={contacts.filter((c) => c.chat === 'private').map((c) => c.username)} sent={sent.length} />
    </div>
    </>
  );
}
