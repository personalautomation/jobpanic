// The vacancy's id as its address gives it, with «Неверно» (shared/url-id.ts, docs/vacancies.md): the model says where the
// id is; the rule, scoped by the code (this page's host, and its path or its first part), is added by the user (never silently).
import { useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';
import { usd } from '../../shared/price.ts';
import { type UrlIdReply, ownKeyed, ruleOf, ruleProblem, ruleText, vacancyIdOf } from '../../shared/url-id.ts';
import { type UrlRule, bareHost, hostOf, isLink, ownRule } from '../../shared/urls.ts';
import { askUrlId } from './engine-client.ts';
import { logProblem } from './problems.ts';
import { saveUserConfig, storedConfig } from './user-config.ts';

/** One rule a scope: the same host (case and www. ignored), and the same path or first path part. */
const sameRule = (a: UrlRule, b: UrlRule) => bareHost(a.host) === bareHost(b.host) && a.pathIs === b.pathIs && a.first === b.first;

/** The user's rules changed: only on the browser's own copy (before the first sync the one in effect is the built-in
 * configuration, which would replace the user's on the disk). */
async function editRules(edit: (rules: UrlRule[]) => UrlRule[]): Promise<void> {
  const c = await storedConfig();
  if (!c) throw new Error(tr('Настройки ещё не получены от companion: правило можно добавить после первой связи с ним.', 'The settings have not come from the companion yet: a rule can be added once it has answered.'));
  await saveUserConfig({ ...c, urlRules: edit(c.urlRules ?? []) });
}

/** `text`: the page's text as captured (or the vacancy's saved text): all the model gets besides the address. Rendered with
 * key={url}: another page starts with no answer. */
export function VacancyId({ url, text }: { url: string; text: string }) {
  const [reply, setReply] = useState<UrlIdReply | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [added, setAdded] = useState(false);
  const [, setEdits] = useState(0); // the id is read again after a rule is added or removed
  // LinkedIn's and Gmail's keys are the code's (a job's id, a post's role, a thread): no rule changes them.
  if (!isLink(url) || ownKeyed(url)) return null;
  const id = vacancyIdOf(url);
  const own = ownRule(new URL(url));
  const ask = async () => {
    setBusy(true);
    setError('');
    setReply(null);
    setAdded(false);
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
  const problem = rule ? ruleProblem(rule, reply, url) : '';
  const failed = (e: unknown) => (void logProblem('url rule not saved', e), setError(messageOf(e)));
  // First (the first rule that matches decides), in place of the one for the same scope.
  const add = async () => {
    if (!rule) return;
    await editRules((rules) => [{ ...rule, changedAt: new Date().toISOString() }, ...rules.filter((r) => !sameRule(r, rule))]);
    setAdded(true);
  };
  const remove = async (r: UrlRule) => {
    await editRules((rules) => rules.filter((x) => !sameRule(x, r)));
    setAdded(false);
    setEdits((n) => n + 1);
  };
  return (
    <div className="small">
      <span className="muted">{tr('ID вакансии', 'Vacancy id')}:</span>{' '}
      {id ? <code title={url}>{id}</code> : <span className="muted">{tr('список — не вакансия', 'a list, not a vacancy')}</span>}{' '}
      <button className="linklike" disabled={busy} onClick={() => void ask()} title={tr('Модель прочтёт адрес и текст этой страницы и скажет, где ID вакансии; платный вызов', 'The model reads the address and the text of this page and says where the vacancy id is; a paid call')}>
        {busy ? tr('Спрашиваю модель…', 'Asking the model…') : tr('Неверно', 'Wrong')}
      </button>
      {own && (
        <div className="muted">
          {tr('По вашему правилу', 'By your rule')}: {ruleText(own)}{' '}
          <button className="linklike" onClick={() => void remove(own).catch(failed)}>
            {tr('✕ убрать', '✕ remove')}
          </button>
        </div>
      )}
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
              ) : problem ? (
                <span className="muted">({tr('не добавить', 'cannot be added')}: {problem})</span>
              ) : (
                <button className="linklike" onClick={() => void add().catch(failed)}>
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
