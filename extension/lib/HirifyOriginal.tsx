// "↗ Open the original" of a Hirify vacancy: in the side panel on its page, and in the Hirify queue's row of actions.
// The click opens the tab with its panel; that panel reveals, follows the link and checks it (`runOriginalJob`).
// In the Hirify window the window reveals first, with no tab (the user's decision, 2026-12-18: a tab that opened and closed
// took the focus): a tab only for a link, opened in the same click while Chrome still lets it open the panel (about 5 s
// after the click, tried 2026-12-18), else by one more click; contacts and Hirify's own application stay in the window.

import { useEffect, useRef, useState } from 'react';
import { templateLine } from '../../shared/analysis.ts';
import { config } from '../../shared/config.ts';
import { profileFor } from '../../shared/hirify.ts';
import { tr } from '../../shared/i18n.ts';
import type { PageCapture } from '../../shared/prompt.ts';
import { telegramUsername } from '../../shared/telegram.ts';
import { hostOf } from '../../shared/urls.ts';
import { type AnalyzeResponse, type Application, hirifyApply, hirifyCover } from './companion.ts';
import { hirifySlug } from './hirify.ts';
import { type OriginalOutcome, type SavedReveal, onReveal, revealAndSave, savedReveal } from './original-job.ts';
import { useAction } from './action.ts';
import { loadSettings } from './settings.ts';
import { logProblem } from './problems.ts';
import { prepareFormFor, setMark } from './engine-client.ts';
import { openOriginalTab } from './source.ts';

/**
 * On a vacancy's page on Hirify, with its API key: the page to apply on, instead of "Show contacts" there. It takes
 * one reveal of the day's allowance, so only on a click; a second click on the same vacancy is free.
 */
export function HirifyOriginal({ d, page, onRevealed, onSent, inRow, inPlace, pulse }: {
  /** The analysis of Hirify's page: its ids and the position. */
  d: Pick<AnalyzeResponse, 'clientId' | 'sessionId'> & { result: { vacancy: { title: string; position?: string } } };
  page: PageCapture;
  onRevealed?: () => void;
  /** Applied on Hirify itself from the window and marked sent: its application. */
  onSent?: (app: Application | null) => void;
  /** In the Hirify queue's row of actions (the user's decision, 2026-12-02): the button highlighted, what it says under the row. */
  inRow?: boolean;
  /** The Hirify window only: it reveals itself, what the reveal gave is shown here, and a tab opens only for a link. */
  inPlace?: boolean;
  /** The likely next step (lib/likely.ts): the button pulses. */
  pulse?: boolean;
}) {
  const id = d.clientId ?? d.sessionId;
  const slug = hirifySlug(page.url);
  const [apiKey, setApiKey] = useState('');
  const [opened, setOpened] = useState(false);
  // Revealed with a link too late to open its tab in the same click: one more click.
  const [late, setLate] = useState(false);
  // Logged once, by run; Hirify's own words stay out of the log (withLog in hirify.ts).
  const { busy, error, run } = useAction(id);
  // Revealed before (in this window or a tab): what it gave, with no Hirify call.
  const [known, setKnown] = useState<SavedReveal>();
  // This window's tab, known before the click.
  const [here, setHere] = useState<number>();
  const revealed = useRef(onRevealed);
  revealed.current = onRevealed;
  useEffect(() => void loadSettings().then((s) => setApiKey(s.hirifyKey)), []);
  useEffect(() => {
    if (!inPlace || !slug) return;
    void savedReveal(slug, d.sessionId).then(setKnown).catch((e) => logProblem('Hirify reveal not read back', e));
    void browser.tabs.getCurrent().then((t) => setHere(t?.id)).catch((e) => logProblem('Hirify window tab not read', e));
    // Revealed by the tab opened from here: decided in the window now, not on the click (a failed first reveal decides nothing).
    return onReveal(slug, (r) => (setKnown(r), revealed.current?.()));
  }, [inPlace, slug]);
  if (!slug || !apiKey) return null;

  // Chrome opens the panel only within about 5 s of the click (tried 2026-12-18: 3 s yes, 6 s no); the tab is made after.
  const GESTURE_MS = 3500;
  const open = () => run('Hirify original tab not opened', async () => {
    const v = d.result.vacancy;
    if (inPlace && !known) {
      // The window reveals; what it gave is shown by `onReveal` above, which decides the vacancy.
      const clicked = Date.now();
      const found = await revealAndSave(await loadSettings(), slug, id);
      if (!found.links.length) return;
      if (Date.now() - clicked > GESTURE_MS) return setLate(true);
    }
    await openOriginalTab({ slug, id, title: v.position || v.title, page, ...(inPlace && here !== undefined && { backTab: here }) });
    setOpened(true);
    // "Apply" = the user applies: the form is prepared whatever the score (docs/forms.md).
    if (inPlace || inRow) void prepareFormFor(id);
    // Revealed before: decided on the click, since the same reveal saved again fires no onReveal (and it was revealed).
    if (!inPlace || known) onRevealed?.();
  });

  // The Hirify window, revealed: no "Contacts" any more, but how to apply (the user's request, 2026-12-08): "Apply" opens
  // the link's tab (as the second click did), a Telegram contact is applied to here, from this analysis.
  if (inPlace && known) {
    const telegram = known.contacts.flatMap((c) => telegramUsername(c) ?? []);
    const note = error || (opened && known.links.length ? tr('Открыта в новой вкладке: её панель сверяет текст и разбирает вакансию.', 'Opened in a new tab: its panel checks the text and analyses the vacancy.')
      : late ? tr('Ссылка раскрыта: нажмите «↗ Откликнуться» ещё раз.', 'Revealed: press “↗ Apply” again.') : '');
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
            {tr(`податься здесь: ответ в пункте ${templateLine()} → «Принять все правки» → «✈ Отправить в Telegram».`, `apply here: the answer in line ${templateLine()} → “Accept all changes” → “✈ Send in Telegram”.`)}
          </span>
        )}
        {others.length > 0 && <span className="hirify-found small">{others.join(', ')}</span>}
        {!known.links.length && !known.contacts.length && <HirifyApply id={id} slug={slug} title={d.result.vacancy.position || d.result.vacancy.title} onSent={onSent} />}
        {note && <span className="hirify-found small">{note}</span>}
      </span>
    );
  }

  const Box = inRow ? 'span' : 'div';
  return (
    <Box className={inRow ? 'hirify-open' : 'banner info small'}>
      <button className={[inRow && 'primary', pulse && 'pulse'].filter(Boolean).join(' ') || undefined} onClick={open} disabled={busy} title={inPlace
        ? tr('Раскрыть контакты: сайт откроется в новой вкладке, а Telegram и почта покажутся здесь, откликаться на них отсюда. Первый раз для вакансии тратит одно раскрытие Hirify, повторно бесплатно', 'Reveal the contacts: a site opens in a new tab, Telegram and e-mail are shown here, to apply to from here. The first time for a vacancy takes one Hirify reveal; again it is free')
        : tr('Раскрыть контакты и открыть оригинал вакансии. Первый раз для вакансии тратит одно раскрытие Hirify, повторно бесплатно', 'Reveal the contacts and open the original. The first time for a vacancy takes one Hirify reveal; again it is free')}>
        {/* Short in the row: it must stay on one line (the user's request, 2026-12-03). */}
        ↗ {inRow ? tr('Откликнуться', 'Apply') : tr('Открыть оригинал', 'Open the original')}
      </button>
      {(opened || error) && (
        <div className={inRow ? 'hirify-found small' : 'sub'}>
          {error || (inPlace
            ? tr('Сайт открыт в новой вкладке: её панель сверяет текст и разбирает вакансию.', 'The site is open in a new tab: its panel checks the text and analyses the vacancy.')
            : tr('Открыт в новой вкладке: её панель раскрывает ссылку, сверяет текст и разбирает оригинал.', 'Opened in a new tab: its panel reveals the link, checks the text and analyses the original.'))}
        </div>
      )}
    </Box>
  );
}

const pickKey = (template: string) => `hirifyProfile:${template}`;

/**
 * No link and no contacts: Hirify takes the application on its platform (the user's decision, 2026-12-16). The model writes
 * the cover letter (the companion: resumes, the vacancy, rules/hirify-cover.md, Hirify's guidance); the user edits it, and
 * only "Send" applies (one of Hirify's applications), then the vacancy is marked sent.
 */
export function HirifyApply({ id, slug, title, onSent }: { id: string; slug: string; title: string; onSent?: (app: Application | null) => void }) {
  const { busy, error, run } = useAction(id);
  const [cover, setCover] = useState<Awaited<ReturnType<typeof hirifyCover>>>();
  const [letter, setLetter] = useState<string>();
  // The profile it goes from: the one of the resume's template (PM, Dir; `profileFor`), else the user's last pick for it.
  const [profile, setProfile] = useState<number>();
  const write = () => run('Hirify cover letter not written', async () => {
    const r = await hirifyCover(await loadSettings(), id);
    const last = Number(localStorage.getItem(pickKey(r.template)));
    setCover(r);
    setProfile((profileFor(r.profiles, r.template === config().templates[0]?.id) ?? r.profiles.find((p) => p.id === last))?.id);
    setLetter(r.letter);
  });
  const send = () => run('Hirify application not sent', async () => {
    await hirifyApply(await loadSettings(), slug, letter ?? '', title, profile!);
    localStorage.setItem(pickKey(cover!.template), String(profile));
    onSent?.(await setMark(id, 'applied', true));
  });
  return (
    <span className="hirify-found small" style={{ flexBasis: '100%' }}>
      {letter === undefined ? (
        <>
          {tr('Hirify не дал ни ссылки, ни контактов: отклик через саму платформу.', 'Hirify gave no link and no contacts: the application goes through the platform itself.')}{' '}
          <button className="primary" disabled={busy} onClick={() => void write()} title={tr('Модель напишет сопроводительное письмо по резюме и вакансии; отправите его после проверки', 'The model writes a cover letter from the resume and the vacancy; you send it after reading it')}>
            ✍ {busy ? tr('Пишу письмо…', 'Writing the letter…') : tr('Откликнуться на Hirify', 'Apply on Hirify')}
          </button>
        </>
      ) : (
        <>
          <textarea value={letter} onChange={(e) => setLetter(e.target.value)} rows={8} style={{ width: '100%' }} disabled={busy} />
          <select value={profile ?? ''} onChange={(e) => setProfile(Number(e.target.value))} disabled={busy} style={{ maxWidth: '100%', marginBottom: 4 }} title={tr('Профиль Hirify, с которым уйдёт отклик', 'The Hirify profile the application goes from')}>
            {profile === undefined && <option value="">{tr('Выберите профиль Hirify…', 'Pick the Hirify profile…')}</option>}
            {cover?.profiles.map((p) => <option key={p.id} value={p.id}>{p.title}</option>)}
          </select>
          <button className="primary" disabled={busy || profile === undefined} onClick={() => void send()} title={tr('Отправить отклик на Hirify с этим письмом: тратит один отклик Hirify', 'Apply on Hirify with this letter: takes one Hirify application')}>
            📨 {tr('Отправить отклик', 'Send the application')}
          </button>{' '}
          <button disabled={busy} onClick={() => setLetter(undefined)}>{tr('Отмена', 'Cancel')}</button>
        </>
      )}
      {error && <div>{error}</div>}
    </span>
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

/**
 * In the panel of an original's tab, and on its waiting page: what the reveal gave. `linkShown`: the panel's 📍 banner already says the page counts as this vacancy (SourceBar, `byLink`),
 * so the text match's line is left out, and the whole block once the cost is no news, when it has nothing else (no contact,
 * no other link): the user's request, 2026-12-17, one banner for one thing.
 */
export function RevealedInfo({ o, linkShown }: { o: OriginalOutcome; linkShown?: boolean }) {
  const r = o.revealed;
  // What the reveal cost is news only for a moment (the user's request, 2026-12-03).
  const [costShown, setCostShown] = useState(true);
  useEffect(() => {
    const t = setTimeout(() => setCostShown(false), 8000);
    return () => clearTimeout(t);
  }, [o]);
  if (linkShown && !costShown && !o.error && r && !r.contacts.length && r.links.length === 1) return null;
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
              {tr(`в анализе нажмите ответ в пункте ${templateLine()} (резюме откроется в Word), затем «Принять все правки» и «✈ Отправить в Telegram»: контакт будет предложен там.`, `in the analysis click the answer in line ${templateLine()} (the resume opens in Word), then “Accept all changes” and “✈ Send in Telegram”: the contact is offered there.`)}
            </div>
          )}
          {!r.links.length && !r.contacts.length && <div>{tr('Hirify не дал ни ссылки, ни контактов.', 'Hirify gave no link and no contacts.')}</div>}
          {r.links.length > 0 && !linkShown && (
            <div>
              {o.byLink
                ? tr('Тексты разные, но ссылка Hirify ведёт на одну вакансию: страница считается этой же вакансией.', 'The texts differ, but Hirify’s link leads to one vacancy: the page counts as this same vacancy.')
                : o.linked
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
