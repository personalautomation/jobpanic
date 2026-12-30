import { useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import type { TelegramChatLink } from '../../../shared/telegram.ts';
import { useAction } from '../../lib/action.ts';
import { type Application, type SavedVacancy, editVacancy, telegramChats } from '../../lib/companion.ts';
import type { VacancyEdit } from '../../../shared/manual.ts';
import { hasWords } from '../../../shared/similarity.ts';
import { loadSettings } from '../../lib/settings.ts';

/** True when it was saved (an error is shown beside). */
type Save = (edit: VacancyEdit) => Promise<boolean>;

const chatKind = (c: TelegramChatLink) => ({ private: tr('личный', 'private'), group: tr('группа', 'group'), channel: tr('канал', 'channel') })[c.chat];

/**
 * What the user can change on the vacancy's page (once it has an application, `noFolder` too): its data, and what it is linked to: e-mail
 * addresses, Telegram contacts and chats. Each change is saved at once.
 */
export function EditVacancy({ id, v, app, onSaved }: { id: string; v: SavedVacancy; app: Application; onSaved: (a: Application) => Promise<void> }) {
  const action = useAction(id);
  const save: Save = async (edit) => {
    let ok = false;
    await action.run('vacancy not edited', async () => {
      const { application } = await editVacancy(await loadSettings(), id, edit);
      ok = true;
      await onSaved(application);
    });
    return ok;
  };
  return (
    <section className="edit-vacancy">
      <Fields v={v} app={app} save={save} busy={action.busy} />
      <List
        label={tr('Другие названия компании', 'Other names of the company')}
        hint={tr('Например, работодатель, если вакансия пришла через агентство или платформу: название или сайт. По ним проверка почты узнаёт новые письма (уже пропущенные привязываются через «✉ Письмо»; название в тексте письма ищется, только если вписать его, а не один сайт), находятся другие отклики в эту компанию и сама вакансия в поиске.', 'The employer, say, when the vacancy came through an agency or a platform: a name or a site. The mail check knows new letters by them (those passed over already are linked with “✉ Letter”; a name in a letter’s text counts only when it is given, not the site alone), and other applications to the company and the vacancy itself in the search are found.')}
        placeholder="alteos.com"
        items={(app.companies ?? []).map((c) => ({ key: c, text: c }))}
        onChange={(companies) => save({ companies })}
        busy={action.busy}
      />
      <List
        label={tr('E-mail вакансии', 'E-mail addresses of the vacancy')}
        hint={tr('Письма с этих адресов и на них привязываются к вакансии; привязанный вручную адрес предлагается для черновика отклика. Отвязанный адрес больше не добавится из текста или писем.', 'Letters from and to them are linked to the vacancy; one linked by hand is offered for the application draft. An unlinked address is never added again from the text or the letters.')}
        placeholder="name@company.com"
        items={(app.emails ?? []).map((e) => ({ key: e.address, text: e.address, note: e.source === 'user' ? '' : e.source === 'vacancy' ? tr('из текста', 'from the text') : tr('из писем', 'from letters') }))}
        onChange={(list) => save({ emails: list })}
        busy={action.busy}
      />
      <List
        label={tr('Telegram-контакты', 'Telegram contacts')}
        hint={tr('Предлагаются для отклика в Telegram, их сообщения показаны ниже. Контакт для отклика из текста вакансии или от Hirify привязывается сам; отвязанный больше не привяжется.', 'Offered for the application in Telegram; their messages are shown below. A contact to apply to in the vacancy text or given by Hirify is linked by itself; an unlinked one is never linked again.')}
        placeholder="@username"
        items={[
          ...(v.telegramAuto ?? []).map((x) => ({ key: x.username, text: `@${x.username}`, href: `https://t.me/${x.username}`, note: x.why === 'hirify' ? tr('от Hirify', 'from Hirify') : tr('из текста', 'from the text') })),
          ...(app.telegram?.contacts ?? []).filter((u) => !v.telegramAuto?.some((x) => x.username.toLowerCase() === u.toLowerCase())).map((u) => ({ key: u, text: `@${u}`, href: `https://t.me/${u}` })),
        ]}
        onChange={(list) => save({ telegram: list })}
        busy={action.busy}
      />
      <Chats linked={app.telegram?.chats ?? []} onChange={(chats) => save({ chats })} busy={action.busy} />
      {action.error && <div className="no small">⚠ {action.error}</div>}
    </section>
  );
}

function Fields({ v, app, save, busy }: { v: SavedVacancy; app: Application; save: Save; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const initial = { company: app.company, title: app.title, position: app.position ?? '', location: app.location ?? v.analyses[0]?.result?.vacancy.location ?? '', urls: (app.urls ?? []).join('\n'), mainUrl: app.mainUrl?.why === 'user' ? app.mainUrl.url : '', description: v.description };
  const [f, setF] = useState(initial);
  const field = (k: keyof typeof f, label: string, rows = 0) => (
    <label className="field">
      <span className="small muted">{label}</span>
      {rows ? <textarea rows={rows} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /> : <input value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
    </label>
  );
  const urls = f.urls.split('\n').map((u) => u.trim()).filter(Boolean);
  // A picked link taken out of the list is picked no more.
  const main = urls.includes(f.mainUrl) ? f.mainUrl : '';
  if (!open) return <button onClick={() => (setF(initial), setOpen(true))}>✎ {tr('Изменить данные вакансии', 'Edit the vacancy’s data')}</button>;
  const changed: VacancyEdit = Object.fromEntries(
    (Object.keys(f) as (keyof typeof f)[]).filter((k) => (k === 'mainUrl' ? main : f[k]) !== initial[k]).map((k) => [k, k === 'urls' ? urls : k === 'mainUrl' ? main : f[k]]),
  );
  return (
    <form
      className="edit-fields"
      onSubmit={(e) => {
        e.preventDefault();
        void save(changed).then((ok) => ok && setOpen(false));
      }}
    >
      {field('company', tr('Компания', 'Company'))}
      {field('title', tr('Позиция (как в вакансии)', 'Title (as in the vacancy)'))}
      {field('position', tr('Должность для резюме', 'Position for the resume'))}
      {field('location', tr('Место', 'Location'))}
      {field('urls', tr('Ссылки на вакансию, по одной в строке', 'Links to the vacancy, one per line'), 3)}
      {urls.length > 1 && (
        <label className="field">
          <span className="small muted">{tr('Главная ссылка', 'Main link')}</span>
          <select value={main} onChange={(e) => setF({ ...f, mainUrl: e.target.value })}>
            <option value="">{tr('Выбирать автоматически', 'Chosen automatically')}</option>
            {[...new Set(urls)].map((u) => <option key={u} value={u}>{u}</option>)}
          </select>
        </label>
      )}
      {field('description', tr('Описание вакансии', 'Description of the vacancy'), 14)}
      <div className="muted small">{tr('Папка и уже сделанное резюме не меняются.', 'The folder and the resume already made do not change.')}</div>
      <div className="row">
        <button type="submit" className="primary" disabled={busy || !Object.keys(changed).length}>{tr('Сохранить', 'Save')}</button>
        <button type="button" onClick={() => setOpen(false)}>{tr('Отмена', 'Cancel')}</button>
      </div>
    </form>
  );
}

function List({ label, hint, placeholder, items, onChange, busy }: {
  label: string; hint: string; placeholder: string; busy: boolean;
  items: { key: string; text: string; note?: string; href?: string }[];
  onChange: (list: string[]) => Promise<boolean>;
}) {
  const [value, setValue] = useState('');
  const keys = items.map((i) => i.key);
  return (
    <div className="linked">
      <div title={hint}><b className="small">{label}</b></div>
      <div className="row chips">
        {items.map((i) => (
          <span key={i.key} className="chip">
            {i.href ? <a href={i.href} target="_blank" rel="noreferrer">{i.text}</a> : i.text}
            {i.note && <span className="muted"> · {i.note}</span>}
            <button className="linklike" disabled={busy} title={tr('Отвязать', 'Unlink')} onClick={() => void onChange(keys.filter((k) => k !== i.key))}> ✕</button>
          </span>
        ))}
        <form className="row" onSubmit={(e) => (e.preventDefault(), value.trim() && void onChange([...keys, value.trim()]).then((ok) => ok && setValue('')))}>
          <input value={value} placeholder={placeholder} aria-label={label} onChange={(e) => setValue(e.target.value)} />
          <button type="submit" disabled={busy || !value.trim()}>＋</button>
        </form>
      </div>
    </div>
  );
}

function Chats({ linked, onChange, busy }: { linked: TelegramChatLink[]; onChange: (chats: TelegramChatLink[]) => Promise<boolean>; busy: boolean }) {
  const [all, setAll] = useState<TelegramChatLink[] | null>(null);
  const [query, setQuery] = useState('');
  const load = useAction();
  const ids = new Set(linked.map((c) => c.chatId));
  const shown = (all ?? []).filter((c) => !ids.has(c.chatId) && hasWords(query, c.title)).slice(0, 30);
  return (
    <div className="linked">
      <div title={tr('Переписка по вакансии в Telegram: её последние сообщения показаны в хронологии ниже (не сохраняются).', 'The correspondence about the vacancy in Telegram: its latest messages are shown in the timeline below (not saved).')}>
        <b className="small">{tr('Чаты Telegram', 'Telegram chats')}</b>
      </div>
      <div className="row chips">
        {linked.map((c) => (
          <span key={c.chatId} className="chip">
            {c.title} <span className="muted">· {chatKind(c)}</span>
            <button className="linklike" disabled={busy} title={tr('Отвязать', 'Unlink')} onClick={() => void onChange(linked.filter((x) => x.chatId !== c.chatId))}> ✕</button>
          </span>
        ))}
        {!all && (
          <button disabled={load.busy} onClick={() => void load.run('telegram chats not listed', async () => setAll((await telegramChats(await loadSettings())).chats))}>
            {load.busy ? tr('Загружаю чаты…', 'Loading the chats…') : `＋ ${tr('Привязать чат', 'Link a chat')}`}
          </button>
        )}
      </div>
      {all && (
        <div className="chat-picker">
          <div className="row">
            <input autoFocus value={query} placeholder={tr('Название чата или имя', 'Chat title or name')} onChange={(e) => setQuery(e.target.value)} />
            <button onClick={() => setAll(null)}>✕</button>
          </div>
          {shown.map((c) => (
            <div key={c.chatId} className="row small">
              <button className="linklike" disabled={busy} onClick={() => void onChange([...linked, c])}>{c.title || '—'}</button>
              <span className="muted">{chatKind(c)}</span>
            </div>
          ))}
          {!shown.length && <div className="muted small">{tr('Ничего не найдено среди последних чатов.', 'Nothing found among the latest chats.')}</div>}
        </div>
      )}
      {load.error && <div className="no small">⚠ {load.error}</div>}
    </div>
  );
}
