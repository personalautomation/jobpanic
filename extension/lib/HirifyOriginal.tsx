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
import { hirifySlug } from './hirify.ts';
import { type OriginalOutcome, revealAndSave, savedReveal } from './original-job.ts';
import type { Revealed } from './hirify.ts';
import { useAction } from './action.ts';
import { loadSettings } from './settings.ts';
import { logProblem } from './problems.ts';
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
  const [here, setHere] = useState<OriginalOutcome>();
  // Logged once, by run; Hirify's own words stay out of the log (withLog in hirify.ts).
  const { busy, error, run } = useAction(id);
  // Revealed before (in this window or a tab): what it gave, with no Hirify call.
  const [known, setKnown] = useState<Pick<Revealed, 'links' | 'contacts'>>();
  useEffect(() => void loadSettings().then((s) => setApiKey(s.hirifyKey)), []);
  useEffect(() => {
    if (inPlace && slug) void savedReveal(slug).then(setKnown).catch((e) => logProblem('Hirify reveal not read back', e));
  }, [inPlace, slug]);
  if (!slug || !apiKey) return null;

  const reveal = () => run('Hirify contacts not revealed', async () => {
    const r = await revealAndSave(await loadSettings(), slug, id);
    setHere({ revealed: r, linked: false });
    setKnown(r);
    onRevealed?.();
  });

  // No await before openOriginalTab: it must run inside the click's user gesture.
  const open = () => run('Hirify original tab not opened', async () => {
    const v = d.result.vacancy;
    await openOriginalTab({ slug, id, title: v.position || v.title, page });
    setOpened(true);
    onRevealed?.();
  });

  // The Hirify window, revealed: no "Contacts" any more, but how to apply (the user's request, 2026-12-08): "Apply" opens
  // the link's tab (as the second click did), a Telegram contact is applied to here, from this analysis.
  if (inPlace && known) {
    const telegram = known.contacts.flatMap((c) => telegramUsername(c) ?? []);
    const others = known.contacts.filter((c) => !telegramUsername(c));
    return (
      <span className="hirify-open">
        {known.links.length > 0 && (
          <button className={['primary', pulse && 'pulse'].filter(Boolean).join(' ')} onClick={open} disabled={busy} title={tr(`Открыть страницу подачи (${hostOf(known.links[0]!)}) в новой вкладке: её панель сверит текст и разберёт её`, `Open the page to apply on (${hostOf(known.links[0]!)}) in a new tab: its panel checks the text and analyses it`)}>
            ↗ {tr('Откликнуться', 'Apply')}
          </button>
        )}
        {telegram.length > 0 && (
          <span className="hirify-found small">
            ✈ {telegram.map((t, n) => <span key={t}>{n > 0 && ', '}<a href={`https://t.me/${t}`} target="_blank" rel="noreferrer">@{t}</a></span>)}:{' '}
            {tr('податься здесь: ответ в строке 8 → «Принять все правки» → «✈ Отправить в Telegram».', 'apply here: the answer in line 8 → “Accept all changes” → “✈ Send in Telegram”.')}
          </span>
        )}
        {others.length > 0 && <span className="hirify-found small">{others.join(', ')}</span>}
        {!known.links.length && !known.contacts.length && <span className="hirify-found small">{tr('Hirify не дал ни ссылки, ни контактов.', 'Hirify gave no link and no contacts.')}</span>}
        {(opened || error) && <span className="hirify-found small">{error || tr('Открыта в новой вкладке: её панель сверяет текст и разбирает вакансию.', 'Opened in a new tab: its panel checks the text and analyses the vacancy.')}</span>}
      </span>
    );
  }

  const link = here?.revealed?.links[0];
  const telegram = here?.revealed?.contacts.some((c) => telegramUsername(c));
  const Box = inRow ? 'span' : 'div';
  return (
    <Box className={inRow ? 'hirify-open' : 'banner info small'}>
      <button className={[inRow && 'primary', pulse && 'pulse'].filter(Boolean).join(' ') || undefined} onClick={inPlace && !link ? reveal : open} disabled={busy} title={tr('Раскрыть контакты и открыть оригинал вакансии. Первый раз для вакансии тратит одно раскрытие Hirify, повторно бесплатно', 'Reveal the contacts and open the original. The first time for a vacancy takes one Hirify reveal; again it is free')}>
        {/* Short in the row: it must stay on one line (the user's request, 2026-12-03). */}
        ↗ {inRow ? tr('Контакты', 'Contacts') : tr('Открыть оригинал', 'Open the original')}
      </button>
      {here && <RevealedInfo o={here} unchecked />}
      {link && !opened && <span className="hirify-found small">{tr(`Hirify дал ссылку: ${hostOf(link)}. Нажмите «↗ Контакты» ещё раз: откроется вкладка, где она сверяется и разбирается.${telegram ? ' Контакт в Telegram при этом остаётся: отправка резюме ему — здесь, как сказано выше.' : ''}`, `Hirify gave a link: ${hostOf(link)}. Click “↗ Contacts” again: a tab opens where it is checked and analysed.${telegram ? ' The Telegram contact stays all the same: the resume is sent to it here, as said above.' : ''}`)}</span>}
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
export function RevealedInfo({ o, unchecked }: { o: OriginalOutcome; unchecked?: boolean }) {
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
          {/* Also beside a link: both are ways to apply, the Telegram one from this analysis (the user's request, 2026-12-08). */}
          {r.contacts.some((c) => telegramUsername(c)) && (
            <div>
              <b>{tr('Откликнуться в Telegram:', 'To apply in Telegram:')}</b>{' '}
              {tr('в анализе нажмите ответ в строке 8 (резюме откроется в Word), затем «Принять все правки» и «✈ Отправить в Telegram»: контакт будет предложен там.', 'in the analysis click the answer in line 8 (the resume opens in Word), then “Accept all changes” and “✈ Send in Telegram”: the contact is offered there.')}
            </div>
          )}
          {!r.links.length && !r.contacts.length && <div>{tr('Hirify не дал ни ссылки, ни контактов.', 'Hirify gave no link and no contacts.')}</div>}
          {r.links.length > 0 && !unchecked && (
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
