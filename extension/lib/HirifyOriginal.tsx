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
import { openHirifyOriginal, openOriginalTab } from './source.ts';

/**
 * On a vacancy's page on Hirify, with its API key: the page to apply on, instead of "Show contacts" there. It takes
 * one reveal of the day's allowance, so only on a click; a second click on the same vacancy is free.
 */
export function HirifyOriginal({ d, page, onRevealed, inRow }: {
  d: AnalyzeResponse;
  page: PageCapture;
  onRevealed?: (r: Revealed) => void;
  /** In the Hirify queue's row of actions (the user's decision, 2026-12-02): the button highlighted, what it found under the row. */
  inRow?: boolean;
}) {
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
    let tab: number | undefined;
    try {
      // Before the reveal: the panel opens only right after the click.
      tab = await openOriginalTab();
      const found = await revealHirify(apiKey, slug);
      // Shown at once: whatever happens next, the reveal is not lost.
      setDone({ ...found, linked: false });
      onRevealed?.(found);
      // A Telegram contact Hirify gives is linked to the vacancy by itself (the user's decision); without the companion it
      // is not, and the same reveal again is free.
      const telegram = found.contacts.filter((c) => telegramUsername(c));
      if (telegram.length) void loadSettings().then((s) => saveHirifyContacts(s, id, telegram)).catch((e) => logProblem('Hirify contacts not saved', e, { sessionId: id }));
      // Asked while the tab opens.
      const text = hirifyOriginalText(apiKey, slug).catch((e) => (void logProblem('Hirify original text not read', e, { sessionId: id }), null));
      const v = d.result.vacancy;
      const opened = tab;
      tab = undefined; // closed by it when Hirify gave no link
      const source = await openHirifyOriginal(opened, found.links, id, v.position || v.title, page, text, (n, of) => setStep([n, of]));
      if (source) {
        saveSource(id, source);
        setDone({ ...found, linked: true });
      }
    } catch (e) {
      if (tab !== undefined) void browser.tabs.remove(tab).catch(() => {});
      void logProblem('Hirify original not opened', e, { sessionId: id });
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
      setStep(null);
    }
  };

  const Box = inRow ? 'span' : 'div';
  return (
    <Box className={inRow ? 'hirify-open' : 'banner info small'}>
      <button className={inRow ? 'primary' : undefined} disabled={busy} onClick={open} title={tr('Первый раз для вакансии тратит одно раскрытие контактов Hirify, повторно бесплатно', 'The first time for a vacancy takes one Hirify contact reveal; again it is free')}>
        {busy && <span className="spinner-inline" />} ↗ {tr('Открыть оригинал', 'Open the original')}
      </button>
      {step && !inRow && <span className="muted"> {tr(`Проверяю ссылку ${step[0]} из ${step[1]}…`, `Checking link ${step[0]} of ${step[1]}…`)}</span>}
      {(done || error || (inRow && step)) && (
        <div className={inRow ? 'hirify-found small' : 'sub'}>
          {inRow && step && <div className="muted">{tr(`Проверяю ссылку ${step[0]} из ${step[1]}…`, `Checking link ${step[0]} of ${step[1]}…`)}</div>}
          {done && (<>
          {done.links.map((url) => (
            <div key={url}><a href={url} target="_blank" rel="noreferrer">{hostOf(url)}</a></div>
          ))}
          {done.contacts.map((c) => <div key={c}>{c}</div>)}
          {!done.links.length && !done.contacts.length && <div>{tr('Hirify не дал ни ссылки, ни контактов.', 'Hirify gave no link and no contacts.')}</div>}
          {!busy && !error && done.links.length > 0 && (
            <div>
              {done.linked
                ? tr('Тексты совпали: анализы связаны.', 'The texts match: the analyses are linked.')
                : tr(
                    'Совпадение текста не подтвердилось, поэтому страница открыта без связи с этим анализом: её панель разбирает её как отдельную вакансию.',
                    'The text match is not confirmed, so the page is open without a link to this analysis: its panel analyses it as a vacancy of its own.',
                  )}
            </div>
          )}
          <div className="muted">
            {done.charged ? tr('Потрачено одно раскрытие', 'One reveal was spent') : tr('Раскрытие не потрачено', 'No reveal was spent')}
            {done.left !== undefined && `, ${tr('осталось', 'left')}: ${done.left}`}
          </div>
          </>)}
          {error && <div>{error}</div>}
        </div>
      )}
    </Box>
  );
}
