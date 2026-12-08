// "↗ Open the original" of a Hirify vacancy: in the side panel on its page, and in the Hirify queue's row of actions.
// In the panel the click only opens the tab with its panel; that panel reveals, follows the link and checks it (`runOriginalJob`).
// The Hirify window stays where it is, so it reveals first itself (the user's decision, 2026-12-08): only contacts are shown
// there, the Telegram ones linked, for the resume and the sending in the same window; a link is offered for a second
// click, which opens the tab as in the panel (Chrome opens its side panel only right after a click; its reveal again is free).
import { useEffect, useState } from 'react';
import { tr } from '../../shared/i18n.ts';
import type { PageCapture } from '../../shared/prompt.ts';
import { telegramUsername } from '../../shared/telegram.ts';
import { hostOf } from '../../shared/urls.ts';
import type { AnalyzeResponse } from './companion.ts';
import { hirifySlug, revealHirify } from './hirify.ts';
import type { OriginalOutcome } from './original-job.ts';
import { messageOf } from './action.ts';
import { saveHirifyContacts } from './companion.ts';
import { logProblem } from './problems.ts';
import { loadSettings } from './settings.ts';
import { openOriginalTab } from './source.ts';

/**
 * On a vacancy's page on Hirify, with its API key: the page to apply on, instead of "Show contacts" there. It takes
 * one reveal of the day's allowance, so only on a click; a second click on the same vacancy is free.
 */
export function HirifyOriginal({ d, page, onRevealed, inRow, inPlace, pulse }: {
  /** The analysis of Hirify's page: its ids and the position. */
  d: Pick<AnalyzeResponse, 'clientId' | 'sessionId'> & { result: { vacancy: { title: string; position?: string } } };
  page: PageCapture;
  onRevealed?: () => void;
  /** In the Hirify queue's row of actions (the user's decision, 2026-12-02): the button highlighted, what it says under the row. */
  inRow?: boolean;
  /** The Hirify window only: reveals here first (the window stays). */
  inPlace?: boolean;
  /** The likely next step (lib/likely.ts): the button pulses. */
  pulse?: boolean;
}) {
  const id = d.clientId ?? d.sessionId;
  const slug = hirifySlug(page.url);
  const [apiKey, setApiKey] = useState('');
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState('');
  const [here, setHere] = useState<OriginalOutcome>();
  const [busy, setBusy] = useState(false);
  useEffect(() => void loadSettings().then((s) => setApiKey(s.hirifyKey)), []);
  if (!slug || !apiKey) return null;

  const reveal = async () => {
    setError('');
    setBusy(true);
    try {
      const s = await loadSettings();
      const found = await revealHirify(s.hirifyKey, slug);
      const telegram = found.contacts.filter((c) => telegramUsername(c));
      if (!found.links.length && telegram.length && id) void saveHirifyContacts(s, id, telegram).catch((e) => logProblem('Hirify contacts not saved', e, { sessionId: id }));
      setHere({ revealed: found, linked: false });
      if (!found.links.length) onRevealed?.();
    } catch (e) {
      // Logged once, here; Hirify's own words stay out of the log (withLog in hirify.ts).
      void logProblem('Hirify contacts not revealed', e, { sessionId: id });
      setError(messageOf(e));
    } finally {
      setBusy(false);
    }
  };

  const open = async () => {
    setError('');
    try {
      const v = d.result.vacancy;
      await openOriginalTab({ slug, id, title: v.position || v.title, page });
      setOpened(true);
      onRevealed?.();
    } catch (e) {
      void logProblem('Hirify original tab not opened', e, { sessionId: id });
      setError(e instanceof Error ? e.message : String(e));
    }
  };

  const link = here?.revealed?.links[0];
  const Box = inRow ? 'span' : 'div';
  return (
    <Box className={inRow ? 'hirify-open' : 'banner info small'}>
      <button className={[inRow && 'primary', pulse && 'pulse'].filter(Boolean).join(' ') || undefined} onClick={inPlace && !link ? reveal : open} disabled={busy} title={tr('Раскрыть контакты и открыть оригинал вакансии. Первый раз для вакансии тратит одно раскрытие Hirify, повторно бесплатно', 'Reveal the contacts and open the original. The first time for a vacancy takes one Hirify reveal; again it is free')}>
        {/* Short in the row: it must stay on one line (the user's request, 2026-12-03). */}
        ↗ {inRow ? tr('Контакты', 'Contacts') : tr('Открыть оригинал', 'Open the original')}
      </button>
      {here && !link && <RevealedInfo o={here} />}
      {link && !opened && <span className="hirify-found small">{tr(`Hirify дал ссылку: ${hostOf(link)}. Нажмите «↗ Контакты» ещё раз: откроется вкладка, где она сверяется и разбирается.`, `Hirify gave a link: ${hostOf(link)}. Click “↗ Contacts” again: a tab opens where it is checked and analysed.`)}</span>}
      {(opened || error) && (
        <div className={inRow ? 'hirify-found small' : 'sub'}>
          {error || tr('Открыт в новой вкладке: её панель раскрывает ссылку, сверяет текст и разбирает оригинал.', 'Opened in a new tab: its panel reveals the link, checks the text and analyses the original.')}
        </div>
      )}
    </Box>
  );
}

/**
 * The vacancy on Hirify's own site, in a new tab: a plain link, no reveal spent (the user's request, 2026-12-03). Yellow,
 * in Hirify's style. Not shown on that very page.
 */
export function HirifySite({ url }: { url: string }) {
  return (
    <a className="hirify-site" href={url} target="_blank" rel="noreferrer" title={tr('Открыть вакансию на сайте Hirify; раскрытие не тратится', 'Open the vacancy on Hirify’s site; no reveal is spent')}>
      Hirify ↗
    </a>
  );
}

/** In the panel of an original's tab, and on its waiting page: what the reveal gave. */
export function RevealedInfo({ o }: { o: OriginalOutcome }) {
  const r = o.revealed;
  // What the reveal cost is news only for a moment (the user's request, 2026-12-03).
  const [costShown, setCostShown] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setCostShown(false), 8000);
    return () => clearTimeout(t);
  }, [o]);
  return (
    <div className="banner info small">
      <b>Hirify</b>
      {o.error && <div className="sub">{o.error}</div>}
      {r && (
        <div className="sub">
          {r.links.map((url) => (
            <div key={url}><a href={url} target="_blank" rel="noreferrer">{hostOf(url)}</a></div>
          ))}
          {!r.links.length && r.contacts.length > 0 && <div>{tr('Ссылки на оригинал Hirify не дал, только контакты:', 'Hirify gave no link to the original, only contacts:')}</div>}
          {r.contacts.map((c) => {
            const tg = telegramUsername(c);
            return <div key={c}>{tg ? <a href={`https://t.me/${tg}`} target="_blank" rel="noreferrer">✈ @{tg}</a> : c}</div>;
          })}
          {!r.links.length && r.contacts.some((c) => telegramUsername(c)) && (
            <div>
              <b>{tr('Откликнуться в Telegram:', 'To apply in Telegram:')}</b>{' '}
              {tr('в анализе нажмите ответ в строке 8 (резюме откроется в Word), затем «Принять все правки» и «✈ Отправить в Telegram»: контакт будет предложен там.', 'in the analysis click the answer in line 8 (the resume opens in Word), then “Accept all changes” and “✈ Send in Telegram”: the contact is offered there.')}
            </div>
          )}
          {!r.links.length && !r.contacts.length && <div>{tr('Hirify не дал ни ссылки, ни контактов.', 'Hirify gave no link and no contacts.')}</div>}
          {r.links.length > 0 && (
            <div>
              {o.linked
                ? tr('Тексты совпали: анализы связаны.', 'The texts match: the analyses are linked.')
                : tr('Совпадение текста не подтвердилось: страница разбирается как отдельная вакансия.', 'The text match is not confirmed: the page is analysed as a vacancy of its own.')}
            </div>
          )}
          {costShown && (
            <div className="muted">
              {r.charged ? tr('Потрачено одно раскрытие', 'One reveal was spent') : tr('Раскрытие не потрачено', 'No reveal was spent')}
              {r.left !== undefined && `, ${tr('осталось', 'left')}: ${r.left}`}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
