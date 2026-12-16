// The vacancy's id as its address gives it, with «Неверно» (shared/url-id.ts, docs/vacancies.md): the model proposes where the
// id is and a rule for the site; the user adds the rule to the configuration (never added silently).
import { useState } from 'react';
import { config } from '../../shared/config.ts';
import { tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';
import { usd } from '../../shared/price.ts';
import { type UrlIdReply, ruleOf, ruleText, vacancyIdOf } from '../../shared/url-id.ts';
import { hostOf, isLink } from '../../shared/urls.ts';
import { askUrlId } from './engine-client.ts';
import { logProblem } from './problems.ts';
import { saveUserConfig } from './user-config.ts';

/** `text`: the page's text as captured (or the vacancy's saved text): all the model gets besides the address. */
export function VacancyId({ url, text }: { url: string; text: string }) {
  const [reply, setReply] = useState<UrlIdReply | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(false);
  if (!isLink(url)) return null;
  const id = vacancyIdOf(url);
  const ask = async () => {
    setBusy(true);
    setError('');
    setReply(null);
    try {
      setReply(await askUrlId(url, text));
    } catch (e) {
      void logProblem('vacancy id not asked', e, { site: hostOf(url) });
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };
  const rule = reply && ruleOf(reply, url);
  const add = async () => {
    if (!rule) return;
    const c = config();
    await saveUserConfig({ ...c, urlRules: [...(c.urlRules ?? []), { ...rule, changedAt: new Date().toISOString() }] });
    setAdded(true); // the id above is read again with the rule
  };
  return (
    <div className="small">
      <span className="muted">{tr('ID вакансии', 'Vacancy id')}:</span>{' '}
      {id ? <code title={url}>{id}</code> : <span className="muted">{tr('список — не вакансия', 'a list, not a vacancy')}</span>}{' '}
      <button className="linklike" disabled={busy} onClick={() => void ask()} title={tr('Модель прочтёт адрес и текст этой страницы и скажет, где ID вакансии; платный вызов', 'The model reads the address and the text of this page and says where the vacancy id is; a paid call')}>
        {busy ? tr('Спрашиваю модель…', 'Asking the model…') : tr('Неверно', 'Wrong')}
      </button>
      {error && <span className="error-text"> {error}</span>}
      {reply && (
        <div>
          {reply.one_vacancy
            ? tr(`Модель: одна вакансия, ID ${reply.id || '—'}.`, `The model: one vacancy, id ${reply.id || '—'}.`)
            : tr('Модель: это список, не вакансия.', 'The model: a list, not a vacancy.')}{' '}
          {reply.why}
          {reply.costUsd !== null && <span className="muted"> ({usd(reply.costUsd)})</span>}
          {rule ? (
            <div>
              {tr('Правило для сайта', 'A rule for the site')}: {ruleText(rule)}{' '}
              {added ? (
                <span className="muted">{tr('добавлено в настройки', 'added to the settings')}</span>
              ) : (
                <button className="linklike" onClick={() => void add().catch((e) => (void logProblem('url rule not saved', e), setError(messageOf(e))))}>
                  {tr('Добавить правило', 'Add the rule')}
                </button>
              )}
            </div>
          ) : (
            <div className="muted">{tr('Правило по умолчанию для этого сайта не меняется.', 'The default rule stays for this site.')}</div>
          )}
        </div>
      )}
    </div>
  );
}
