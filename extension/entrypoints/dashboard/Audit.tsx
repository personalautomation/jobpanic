import { config } from '../../../shared/config.ts';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import { type AuditEntry, type AuditLetter, type MailAudit as AuditData, type MailBrief, type ReportedApplication, mailKindLabel, trashWanted } from '../../../shared/mail.ts';
import { ApplicationLink, GmailLink, fmtDate, statusLabel } from '../../lib/ApplicationInfo.tsx';
import { messageOf } from '../../../shared/problems.ts';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';
import { CompanionOffline, audit } from '../../lib/companion.ts';
import { useCompanionBack } from '../../lib/companion-back.ts';
import { hasWords } from '../../../shared/similarity.ts';
import { logProblem } from '../../lib/problems.ts';
import { loadSettings } from '../../lib/settings.ts';

type Tab = 'journal' | 'letters' | 'emails' | 'unlinked';

/** Under ⚠: failed, or a call nobody asked for. */
const failed = (e: AuditEntry) => !e.ok || !!e.unasked;

const actionLabel = (e: AuditEntry): string =>
  e.action === 'send' && e.channel === 'telegram' ? `✈ ${tr('отклик в Telegram', 'application in Telegram')}`
  : e.action === 'send' && e.channel === 'hirify' ? `📨 ${tr('отклик на Hirify', 'application on Hirify')}`
  : e.action === 'send' ? `📨 ${tr('отклик письмом из Gmail', 'application letter from Gmail')}`
  : e.action === 'draft' ? `✉ ${tr('черновик отклика в Gmail', 'application draft in Gmail')}`
  : e.action === 'read' ? `👁 ${tr('прочитано в Telegram (очередь Hirify)', 'marked read in Telegram (the Hirify queue)')}`
  : e.action === 'trash' ? `🗑 ${tr('в корзину', 'to the trash')}`
  : e.action === 'label' ? `🏷 ${tr('ярлык', 'label')} «${e.label}»`
  : `➕ ${tr('создан ярлык', 'label created')} «${e.label}»`;

function Vacancy({ v }: { v?: ReportedApplication }) {
  if (!v) return <span className="muted">{tr('не привязано', 'not linked')}</span>;
  return <ApplicationLink id={v.application}>{v.company} — {v.title}</ApplicationLink>;
}

function Letter({ m }: { m?: MailBrief & { trash?: string } }) {
  if (!m) return null;
  return (
    <span title={m.from}>
      <GmailLink m={m}>{m.subject || m.from || m.id}</GmailLink>
      {m.from && <span className="muted"> · {m.from}</span>}
    </span>
  );
}

/** The audit page of the dashboard: what the extension changed in outside services (Gmail), and what is linked where. */
export function Audit() {
  const [data, setData] = useState<AuditData | null>(null);
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [tab, setTab] = useState<Tab>('journal');
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    try {
      setData(await audit(await loadSettings()));
      setError('');
      setOffline(false);
    } catch (e) {
      setOffline(e instanceof CompanionOffline);
      if (e instanceof CompanionOffline) return;
      void logProblem('audit', e);
      setError(messageOf(e));
    }
  }, []);
  useEffect(() => void load(), [load]);
  useCompanionBack(offline, load);

  if (offline) return <div className="banner warn small">{tr('Журнал аудита хранится у companion, а он недоступен.', 'The audit journal is kept by the companion, which is unavailable.')}</div>;
  if (error) return <ErrorBanner message={error} />;
  if (!data) return <p className="muted">{tr('Загружаю…', 'Loading…')}</p>;

  const tabs: [Tab, string, number][] = [
    ['journal', tr('Изменения в Gmail и Telegram', 'Changes in Gmail and Telegram'), data.events.length],
    ['letters', tr('Привязанные письма', 'Linked letters'), data.letters.length],
    ['emails', tr('Адреса вакансий', 'Vacancy addresses'), data.emails.reduce((n, v) => n + v.emails.length, 0)],
    ['unlinked', tr('Отвязанные и «нет»', 'Unlinked and “no”'), data.unlinked.length + data.refused.length],
  ];
  return (
    <section>
      <div className="row chips" role="tablist">
        {tabs.map(([t, label, n]) => (
          <button key={t} role="tab" className={`chip ${tab === t ? 'active' : ''}`} aria-selected={tab === t} onClick={() => setTab(t)}>{label} {n}</button>
        ))}
        <button title={tr('Обновить', 'Update')} onClick={() => void load()}>↻</button>
      </div>
      <div className="row filters">
        <input type="search" value={query} placeholder={tr('Компания, тема, отправитель, адрес…', 'Company, subject, sender, address…')} aria-label={tr('Поиск', 'Search')} onChange={(e) => setQuery(e.target.value)} />
      </div>
      {tab === 'journal' && <Journal data={data} query={query} />}
      {tab === 'letters' && <LinkedLetters list={data.letters} query={query} />}
      {tab === 'emails' && <Emails data={data} query={query} />}
      {tab === 'unlinked' && <Unlinked data={data} query={query} />}
    </section>
  );
}

function Journal({ data, query }: { data: AuditData; query: string }) {
  const [only, setOnly] = useState<'all' | AuditEntry['action'] | 'failed'>('all');
  const shown = useMemo(
    () => data.events.filter((e) => (only === 'all' || (only === 'failed' ? failed(e) : e.action === only)) && hasWords(query, e.letter?.subject, e.letter?.from, e.vacancy?.company, e.vacancy?.title, e.label, e.to, e.chat, e.unasked)),
    [data, only, query],
  );
  const count = (f: typeof only) => data.events.filter((e) => (f === 'all' ? true : f === 'failed' ? failed(e) : e.action === f)).length;
  const waiting = data.waiting.trash.length + data.waiting.label.length + (data.waiting.loose?.length ?? 0);
  return (
    <>
      <p className="muted small">
        {tr(
          `Плагин меняет в Gmail только это: убирает в корзину автоответы «резюме получено» (если письмо одно в переписке) и отказы, текст которых уже сохранён, и ставит ярлык «${config().gmailLabel}» на письма о работе. По вашей кнопке он создаёт черновик отклика или отправляет письмо с резюме на адрес вакансии. Письма он не удаляет навсегда и не читает те, что не о работе. В Telegram он отправляет только отклик с резюме контакту вакансии, по вашей кнопке; сообщения он не меняет и не удаляет (мост к Telegram этого не умеет), здесь и каждая неудачная попытка.`,
          `The extension changes only this in Gmail: it moves to the trash automatic “application received” letters (when alone in their thread) and refusals whose text is already saved, and gives letters about work the label “${config().gmailLabel}”. On your click it makes an application draft or sends the letter with the resume to the vacancy’s address. It never deletes letters for good, and never reads those not about work. In Telegram it sends only the application with the resume to the vacancy’s contact, on your click; it never edits or deletes messages (the Telegram bridge cannot), and every failed attempt is here too.`,
        )}{' '}
        {data.since
          ? tr(`Журнал ведётся с ${fmtDate(data.since, 'numeric')}; более ранние записи (↺) восстановлены по сохранённым данным: корзина — по времени, сохранённому у письма вакансии, ярлыки — только из последней проверки.`, `The journal is kept since ${fmtDate(data.since, 'numeric')}; earlier entries (↺) are restored from what was saved: the trash by the time kept with the vacancy's letter, labels only from the last check.`)
          : tr('Журнал начнётся со следующей проверки почты; записи с ↺ восстановлены по сохранённым данным: корзина — по времени, сохранённому у письма вакансии, ярлыки — только из последней проверки.', 'The journal starts with the next mail check; entries with ↺ are restored from what was saved: the trash by the time kept with the vacancy’s letter, labels only from the last check.')}
      </p>
      <div className="row chips">
        {(['all', 'trash', 'label', 'send', 'draft', 'read', 'failed'] as const).filter((f) => (f !== 'send' && f !== 'draft' && f !== 'read') || count(f)).map((f) => (
          <button key={f} className={`chip ${only === f ? 'active' : ''}`} aria-pressed={only === f} onClick={() => setOnly(f)}>
            {{ all: tr('Все', 'All'), trash: `🗑 ${tr('Корзина', 'Trash')}`, label: `🏷 ${tr('Ярлыки', 'Labels')}`, send: `📨 ${tr('Отклики (Telegram, письма)', 'Applications (Telegram, letters)')}`, draft: `✉ ${tr('Черновики', 'Drafts')}`, read: `👁 ${tr('Очередь Hirify', 'Hirify queue')}`, failed: `⚠ ${tr('Не удалось или не по заказу', 'Failed or unasked')}` }[f]} {count(f)}
          </button>
        ))}
      </div>
      {waiting > 0 && (
        <details className="card small">
          <summary>{tr(`Ждут следующей проверки почты: ${waiting}`, `Waiting for the next mail check: ${waiting}`)}</summary>
          {data.waiting.trash.map((l) => <div key={l.letter.id}>🗑 <Letter m={l.letter} /> · <Vacancy v={l} /></div>)}
          {data.waiting.loose?.map((m) => <div key={m.id}>🗑 <Letter m={m} /> · {tr('отказ Hirify, вакансии нет в JobPanic', 'a refusal from Hirify, the vacancy is not in JobPanic')}</div>)}
          {data.waiting.label.map((m) => <div key={m.id}>🏷 <Letter m={m} /></div>)}
        </details>
      )}
      <table className="small audit">
        <thead><tr><th>{tr('Когда', 'When')}</th><th>{tr('Что', 'What')}</th><th>{tr('Письмо или чат', 'Letter or chat')}</th><th>{tr('Вакансия', 'Vacancy')}</th></tr></thead>
        <tbody>
          {shown.map((e, i) => (
            <tr key={i} className={e.ok ? undefined : 'failed'}>
              <td title={e.restored ? tr('Восстановлено по сохранённым данным', 'Restored from what was saved') : undefined}>{fmtDate(e.at, 'numeric')}{e.restored && ' ↺'}</td>
              <td>{actionLabel(e)}{e.unasked && <div className="no">⚠ {tr('модель сделала вызов, о котором не просили', 'the model made a call nobody asked for')}: <code>{e.unasked}</code></div>}{!e.ok && <div className="no">⚠ {tr('не удалось', 'failed')}{e.error && `: ${e.error}`}</div>}</td>
              <td>{e.to ? <>{e.action === 'draft' || (e.action === 'send' && e.channel !== 'telegram') ? (e.url ? <a href={e.url} target="_blank" rel="noreferrer">{e.to}</a> : e.to) : <a href={`https://t.me/${e.to.replace(/^@/, '')}`} target="_blank" rel="noreferrer">{e.to}</a>}{e.chat && <span className="muted"> · {e.chat}</span>}{e.file && <div className="muted">📎 {e.file}</div>}</> : e.letter ? <><Letter m={e.letter} />{e.letter.date && <div className="muted">{fmtDate(e.letter.date, 'numeric')} · {mailKindLabel(e.letter.kind)}</div>}</> : '—'}</td>
              <td>{e.action === 'create-label' ? '—' : <Vacancy v={e.vacancy} />}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!shown.length && <p className="muted">{tr('Записей нет.', 'No entries.')}</p>}
    </>
  );
}

function LinkedLetters({ list, query }: { list: AuditLetter[]; query: string }) {
  const shown = list.filter((l) => hasWords(query, l.letter.subject, l.letter.from, l.company, l.title));
  return (
    <>
      <p className="muted small">
        {tr(
          'Письма, привязанные к вакансиям (их тексты сохранены). Если письмо не про эту вакансию, откройте вакансию и отвяжите переписку там (раздел «Письма»): тексты не удаляются, а переписка больше не привяжется к ней сама.',
          'Letters linked to vacancies (their texts are saved). When one is not about its vacancy, open the vacancy and unlink the thread there (the “Letters” part): the texts are not deleted, and the thread is never linked to it again by itself.',
        )}
      </p>
      <table className="small audit">
        <thead><tr><th>{tr('Дата письма', 'Letter date')}</th><th>{tr('Вид', 'Kind')}</th><th>{tr('Письмо', 'Letter')}</th><th>{tr('Вакансия', 'Vacancy')}</th></tr></thead>
        <tbody>
          {shown.map((l) => (
            <tr key={l.letter.id}>
              <td>{fmtDate(l.letter.date, 'numeric')}</td>
              <td>{mailKindLabel(l.letter.kind)}{trashWanted(l.letter) && <div className="muted">{tr('ждёт корзины', 'trash pending')}</div>}</td>
              <td><Letter m={l.letter} /></td>
              <td><Vacancy v={l} /><div className="muted">{statusLabel(l.status, l.noFolder)}</div></td>
            </tr>
          ))}
        </tbody>
      </table>
      {!shown.length && <p className="muted">{tr('Писем нет.', 'No letters.')}</p>}
    </>
  );
}

function Emails({ data, query }: { data: AuditData; query: string }) {
  const shown = data.emails.filter((v) => hasWords(query, v.company, v.title, ...v.emails.map((e) => e.address)));
  return (
    <>
      <p className="muted small">
        {tr(
          'Письмо с такого адреса (или ваше письмо на него) привязывается к этой вакансии. «Из вакансии» — адрес есть в тексте вакансии и решает сам; «из писем» — адрес компании или рекрутёра, он не выбирает между несколькими откликами в одну компанию. Отвязка переписки убирает адреса, которые были только в ней.',
          'A letter from such an address (or yours to it) is linked to this vacancy. “From the vacancy”: the address is in the vacancy text and decides alone; “from letters”: the company’s or a recruiter’s address, which does not choose among several applications to one company. Unlinking a thread removes the addresses only it had.',
        )}
      </p>
      <table className="small audit">
        <thead><tr><th>{tr('Вакансия', 'Vacancy')}</th><th>{tr('Адреса', 'Addresses')}</th></tr></thead>
        <tbody>
          {shown.map((v) => (
            <tr key={v.application}>
              <td><Vacancy v={v} /></td>
              <td>{v.emails.map((e) => (
                <div key={e.address}>{e.address} <span className="muted">· {e.source === 'vacancy' ? tr('из вакансии', 'from the vacancy') : e.source === 'user' ? tr('привязан вручную', 'linked by hand') : tr('из писем', 'from letters')}</span></div>
              ))}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!shown.length && <p className="muted">{tr('Адресов нет.', 'No addresses.')}</p>}
    </>
  );
}

function Unlinked({ data, query }: { data: AuditData; query: string }) {
  const letters = data.unlinked.filter((m) => hasWords(query, m.subject, m.from));
  const refused = data.refused.filter((r) => hasWords(query, r.company, r.title));
  return (
    <>
      <h3>{tr('Отвязанные вами письма', 'Letters you unlinked')}</h3>
      <p className="muted small">{tr('Их тексты сохранены; привязать снова можно со страницы вакансии.', 'Their texts are kept; link them again from the vacancy’s page.')}</p>
      {letters.map((m) => (
        <div key={m.id} className="small">{fmtDate(m.date, 'numeric')} · {mailKindLabel(m.kind)} · <Letter m={m} /></div>
      ))}
      {!letters.length && <p className="muted small">{tr('Нет.', 'None.')}</p>}
      <h3>{tr('Ваши ответы «нет»', 'Your “no” answers')}</h3>
      <p className="muted small">{tr('Эта переписка не про эту вакансию: она к ней больше не привяжется сама.', 'This thread is not about this vacancy: it is never linked to it again by itself.')}</p>
      {refused.map((r) => (
        <div key={`${r.threadId} ${r.application}`} className="small">
          <a href={r.url} target="_blank" rel="noreferrer">{tr('переписка', 'thread')} {r.threadId}</a> · <Vacancy v={r} />
        </div>
      ))}
      {!refused.length && <p className="muted small">{tr('Нет.', 'None.')}</p>}
    </>
  );
}
