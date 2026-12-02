import { useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import { type ManualApplication, type ManualChoice, isManual } from '../../../shared/manual.ts';
import { fmtDate, statusLabel, vacancyPage } from '../../lib/ApplicationInfo.tsx';
import { useAction } from '../../lib/action.ts';
import { type Application, addManual } from '../../lib/companion.ts';
import { loadSettings } from '../../lib/settings.ts';

/** For <input type="datetime-local">: the browser's own time. */
const localTime = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

const empty = () => ({ id: `manual-${crypto.randomUUID()}`, company: '', title: '', url: '', appliedAt: localTime(new Date()), text: '', emails: '', note: '' });

/** An application sent without the extension. Its id is kept until it is added: sent again, it is added once. */
export function ManualForm({ onAdded, onClose }: { onAdded: (a: Application) => void; onClose: () => void }) {
  const [form, setForm] = useState(empty);
  const [exists, setExists] = useState<Application | null>(null);
  const [added, setAdded] = useState<Application | null>(null);
  const { busy, error, run } = useAction();
  const set = (name: keyof ManualApplication) => ({
    value: form[name],
    onChange: (e: { target: { value: string } }) => {
      setForm({ ...form, [name]: e.target.value });
      setExists(null); // it was about what was there before
    },
  });
  const submit = (choice?: ManualChoice) =>
    run('manual application not added', async () => {
      const at = new Date(form.appliedAt);
      const m: ManualApplication = { ...form, url: form.url.trim(), appliedAt: Number.isNaN(at.getTime()) ? '' : at.toISOString() };
      if (!isManual(m)) throw Object.assign(new Error(tr('Заполните компанию, позицию и дату, а ссылку укажите целиком, с https://.', 'Fill in the company, the position and the date; a link must be a whole one, with https://.')), { expected: true });
      const r = await addManual(await loadSettings(), m, choice);
      if ('exists' in r) return setExists(r.exists);
      setExists(null);
      setAdded(r.application);
      setForm(empty());
      onAdded(r.application);
    });
  const page = (a: Application) => <a href={vacancyPage(a.cvSessionId ?? a.sessionIds[0] ?? '')} target="_blank" rel="noreferrer">{a.company} · {a.title}</a>;
  return (
    <form className="card manual" onSubmit={(e) => (e.preventDefault(), void submit())}>
      <h3>{tr('Отклик не через плагин', 'An application sent without the extension')}</h3>
      {added && <div className="banner info">✓ {tr('Добавлено', 'Added')}: {page(added)}</div>}
      <div className="fields">
        <label>{tr('Компания', 'Company')} *<input {...set('company')} required maxLength={200} autoFocus /></label>
        <label>{tr('Позиция', 'Position')} *<input {...set('title')} required maxLength={300} /></label>
        <label>{tr('Когда отправлен', 'When it was sent')} *<input {...set('appliedAt')} type="datetime-local" required max={localTime(new Date())} /></label>
        <label>{tr('Ссылка на вакансию', 'Link to the vacancy')}<input {...set('url')} type="url" placeholder="https://" /></label>
        <label className="wide">
          {tr('Адреса компании или рекрутера', 'Addresses of the company or the recruiter')}<input {...set('emails')} placeholder="anna@company.com" />
          <span className="hint">{tr('По ним к отклику будут привязываться письма. Адреса из текста вакансии добавятся при проверке почты.', 'Letters are linked to the application by them. Those in the text of the vacancy are added when the mail is checked.')}</span>
        </label>
        <label className="wide">{tr('Текст вакансии', 'Text of the vacancy')}<textarea {...set('text')} rows={4} maxLength={200_000} placeholder={tr('Останется у вас, даже если вакансию снимут', 'It stays here even when the ad is gone')} /></label>
        <label className="wide">{tr('Заметка', 'Note')}<textarea {...set('note')} rows={2} maxLength={20_000} placeholder={tr('Например: отправил на сайте компании, через знакомого', 'For example: sent on the company’s site, through a friend')} /></label>
      </div>
      {exists && (
        <div className="banner warn">
          {tr('Похоже, этот отклик уже есть', 'It looks like this application is here already')}: {page(exists)}, {statusLabel(exists.status)} {fmtDate(exists.appliedAt)}
          <div className="row">
            <button type="button" className="primary" disabled={busy} onClick={() => submit('existing')}>
              {exists.status === 'applied' ? tr('Это он, дополнить', 'It is this one, add to it') : tr('Это он, отметить отправленным', 'It is this one, mark it as sent')}
            </button>
            <button type="button" disabled={busy} onClick={() => submit('new')}>{tr('Это другой, добавить', 'It is another one, add it')}</button>
          </div>
        </div>
      )}
      <div className="row">
        {!exists && <button className="primary" disabled={busy}>{tr('Добавить', 'Add')}</button>}
        <button type="button" disabled={busy} onClick={onClose}>{tr('Закрыть', 'Close')}</button>
        {busy && <span className="spinner-inline" role="status" />}
        {error && <span className="error-text small">{error}</span>}
      </div>
    </form>
  );
}
