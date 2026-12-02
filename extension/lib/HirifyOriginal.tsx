// "↗ Open the original" of a Hirify vacancy: in the side panel on its page, and in the dashboard's Hirify queue.
import { useEffect, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import type { PageCapture } from '../../shared/prompt.ts';
import { telegramUsername } from '../../shared/telegram.ts';
import { hostOf } from '../../shared/urls.ts';
import { type AnalyzeResponse, saveHirifyContacts } from './companion.ts';
import { saveSource } from './engine-client.ts';
import { type Revealed, hirifyOriginalText, hirifySlug, revealHirify } from './hirify.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';
import type { SourceResult } from '../../shared/source.ts';
import { openHirifyOriginal } from './source.ts';

/**
 * On a vacancy's page on Hirify, with its API key: the page to apply on, instead of "Show contacts" there. It takes
 * one reveal of the day's allowance, so only on a click; a second click on the same vacancy is free.
 */
/** The page found, for the Hirify window: `source` when its text is confirmed (the analyses are linked by it). */
export interface Original { url: string; source: SourceResult | null }

/**
 * `onOriginal`: the Hirify window shows the page itself, and no tab is opened; `onRevealed`: the reveal was made.
 */
export function HirifyOriginal({ d, page, onRevealed, onOriginal }: { d: AnalyzeResponse; page: PageCapture; onRevealed?: (r: Revealed) => void; onOriginal?: (o: Original) => void }) {
  const id = d.clientId ?? d.sessionId;
  const slug = hirifySlug(page.url);
  const [apiKey, setApiKey] = useState('');
  const [busy, setBusy] = useState(false);
  /** Which link is being checked: up to three, each up to 20 s. */
  const [step, setStep] = useState<[number, number] | null>(null);
  const [error, setError] = useState('');
  const [done, setDone] = useState<(Revealed & { linked: boolean }) | null>(null);
  useEffect(() => void loadSettings().then((s) => setApiKey(s.hirifyKey)), []);
  if (!slug || !apiKey) return null;

  const open = async () => {
    setBusy(true);
    setError('');
    try {
      const found = await revealHirify(apiKey, slug);
      // Shown at once: whatever happens next, the reveal is not lost.
      setDone({ ...found, linked: false });
      onRevealed?.(found);
      // A Telegram contact Hirify gives is linked to the vacancy by itself (the user's decision); without the companion it
      // is not, and the same reveal again is free.
      const telegram = found.contacts.filter((c) => telegramUsername(c));
      if (telegram.length) void loadSettings().then((s) => saveHirifyContacts(s, id, telegram)).catch((e) => logProblem('Hirify contacts not saved', e, { sessionId: id }));
      if (!found.links.length) return;
      // Shown at once in the Hirify window; replaced by the confirmed one when the check finds another.
      onOriginal?.({ url: found.links[0]!, source: null });
      const text = await hirifyOriginalText(apiKey, slug).catch((e) => (void logProblem('Hirify original text not read', e, { sessionId: id }), null));
      const v = d.result.vacancy;
      const source = await openHirifyOriginal(found.links, id, v.position || v.title, page, text, (n, of) => setStep([n, of]), !onOriginal);
      if (source?.url && source.url !== found.links[0]) onOriginal?.({ url: source.url, source });
      else if (source) onOriginal?.({ url: found.links[0]!, source });
      if (source) {
        saveSource(id, source);
        setDone({ ...found, linked: true });
      }
    } catch (e) {
      void logProblem('Hirify original not opened', e, { sessionId: id });
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setStep(null);
    }
  };

  return (
    <div className="banner info small">
      <button disabled={busy} onClick={open} title={tr('Первый раз для вакансии тратит одно раскрытие контактов Hirify, повторно бесплатно', 'The first time for a vacancy takes one Hirify contact reveal; again it is free')}>
        {busy && <span className="spinner-inline" />} ↗ {tr('Открыть оригинал', 'Open the original')}
      </button>
      {step && <span className="muted"> {tr(`Проверяю ссылку ${step[0]} из ${step[1]}…`, `Checking link ${step[0]} of ${step[1]}…`)}</span>}
      {done && (
        <div className="sub">
          {done.links.map((url) => (
            <div key={url}><a href={url} target="_blank" rel="noreferrer">{hostOf(url)}</a></div>
          ))}
          {done.contacts.map((c) => <div key={c}>{c}</div>)}
          {!done.links.length && !done.contacts.length && <div>{tr('Hirify не дал ни ссылки, ни контактов.', 'Hirify gave no link and no contacts.')}</div>}
          {!busy && !error && done.links.length > 0 && (
            <div>
              {done.linked
                ? tr('Тексты совпали: анализы связаны.', 'The texts match: the analyses are linked.')
                : onOriginal
                  ? tr('Совпадение текста не подтвердилось: страница показана слева, но с этим анализом не связана.', 'The text match is not confirmed: the page is shown on the left, but not linked to this analysis.')
                  : tr(
                    'Совпадение текста не подтвердилось, поэтому страница открыта без связи с этим анализом. Проверьте её и нажмите там на иконку.',
                    'The text match is not confirmed, so the page is open without a link to this analysis. Check it and click the icon there.',
                  )}
            </div>
          )}
          <div className="muted">
            {done.charged ? tr('Потрачено одно раскрытие', 'One reveal was spent') : tr('Раскрытие не потрачено', 'No reveal was spent')}
            {done.left !== undefined && `, ${tr('осталось', 'left')}: ${done.left}`}
          </div>
        </div>
      )}
      {error && <div className="sub">{error}</div>}
    </div>
  );
}
