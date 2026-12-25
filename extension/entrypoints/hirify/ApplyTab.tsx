// The phone's tab «Отклик» in the Hirify window (docs/mobile.md; the user's request, 2026-12-18): opened, it is where one
// applies, with no more buttons on the way: the employer's site (inside, when the site lets itself be framed), the
// Telegram and e-mail sending, or the application on Hirify itself. Opening it is the laptop's "↗ Откликнуться": the
// first time it takes one Hirify reveal.
import { useEffect, useRef, useState } from 'react';
import { tr } from '../../../shared/i18n.ts';
import { messageOf } from '../../../shared/problems.ts';
import type { PageCapture } from '../../../shared/prompt.ts';
import { type PreparedForm, prepForUrl } from '../../../shared/form-prep.ts';
import { telegramUsername } from '../../../shared/telegram.ts';
import { hostOf } from '../../../shared/urls.ts';
import { type AnalyzeResponse, type Application, request } from '../../lib/companion.ts';
import { hirifySlug } from '../../lib/hirify.ts';
import { HirifyApply } from '../../lib/HirifyOriginal.tsx';
import { type SavedReveal, onReveal, revealAndSave, savedReveal } from '../../lib/original-job.ts';
import { logProblem, withDetails } from '../../lib/problems.ts';
import { ErrorBanner } from '../../lib/CopyForClaude.tsx';
import { loadSettings } from '../../lib/settings.ts';
import { TelegramSend } from '../../lib/TelegramSend.tsx';
import { companionFetch } from '../../web/proxy.ts';
import { AppliedButton } from '../sidepanel/Lines.tsx';
import { PreparedLine } from '../sidepanel/FormsLine.tsx';

/** Whether a site lets itself be framed (undefined: not known), asked once a page's life. */
const frames = new Map<string, Promise<boolean | undefined>>();
function frameOf(url: string): Promise<boolean | undefined> {
  if (!frames.has(url)) {
    frames.set(url, companionFetch(url, {}, true).then((r) => {
      if (r.frame === undefined) frames.delete(url);
      return r.frame;
    }, (e) => {
      // A site down or refusing bots (TypeError, as fetch's) is no problem of ours: logged as expected. Not known: asked again next time.
      void logProblem('employer site not checked for a frame', e instanceof TypeError ? withDetails(e, { expected: true }) : e, { site: hostOf(url) });
      frames.delete(url);
      return undefined;
    }));
  }
  return frames.get(url)!;
}

/**
 * The shown vacancy's site when it is known without a reveal (found by the search, or revealed before) and cannot be
 * framed: the tap on «Отклик» opens it at once (the user's decision, 2026-12-18), being a tap (a browser opens nothing else).
 */
export function useSiteOutside(shown: { data: AnalyzeResponse; page: PageCapture } | undefined): string | undefined {
  const [outside, setOutside] = useState<string>();
  const d = shown?.data;
  const pageUrl = shown?.page.url;
  useEffect(() => {
    setOutside(undefined);
    const slug = pageUrl ? hirifySlug(pageUrl) : undefined;
    if (!d || !slug) return;
    let live = true;
    const check = async (url: string | undefined) => {
      if (url && (await frameOf(url)) === false && live) setOutside(url);
    };
    const found = d.source?.status === 'found' ? d.source.url : undefined;
    if (found) void check(found);
    else void savedReveal(slug, d.sessionId).then((r) => check(r?.links[0]), (e) => logProblem('Hirify reveal not read back', e));
    // Revealed meanwhile (the first tap on «Отклик»): the next tap opens it.
    const off = found ? undefined : onReveal(slug, (r) => void check(r.links[0]));
    return () => ((live = false), off?.());
  }, [d?.sessionId, d?.source?.url, pageUrl]);
  return outside;
}

/** Made when the tab is first opened for the vacancy: the reveal then. */
export function ApplyTab({ d, page, app, onRevealed, setLive, onSent }: {
  d: AnalyzeResponse;
  page: PageCapture;
  app: Application | null;
  onRevealed: () => void;
  setLive: (sessionId: string, a: Application | null) => void;
  /** Marked sent here: the window goes on to the next vacancy. */
  onSent: (a: Application | null) => void;
}) {
  const id = d.clientId ?? d.sessionId;
  const onApp = (a: Application | null) => setLive(d.sessionId, a);
  const slug = hirifySlug(page.url);
  const [known, setKnown] = useState<SavedReveal | null>();
  const [error, setError] = useState('');
  const asked = useRef(false);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    if (!slug) return;
    void savedReveal(slug, d.sessionId).then((r) => setKnown(r ?? null), (e) => (void logProblem('Hirify reveal not read back', e), setKnown(null)));
    return onReveal(slug, setKnown);
  }, [slug]);
  useEffect(() => {
    if (!slug || known === undefined || asked.current) return;
    asked.current = true;
    // "Apply" = the user applies: decided (a failed first reveal decides nothing). The phone prepares no form (the laptop's
    // browser does, docs/forms.md): those prepared ahead are shown.
    if (known || d.source?.status === 'found') return onRevealed();
    void (async () => {
      try {
        setKnown(await revealAndSave(await loadSettings(), slug, d.sessionId));
        onRevealed();
      } catch (e) {
        void logProblem('Hirify reveal not made', e, { sessionId: d.sessionId });
        setError(messageOf(e));
      }
    })();
  }, [known, tries]);

  if (!slug) return null;
  if (error) return (
    <>
      <ErrorBanner small message={`${tr('Hirify не раскрыл контакты', 'Hirify did not reveal the contacts')}: ${error}`} />
      <button onClick={() => ((asked.current = false), setError(''), setTries((n) => n + 1))}>↻ {tr('Ещё раз', 'Again')}</button>
    </>
  );
  const site = (d.source?.status === 'found' && d.source.url) || known?.links[0];
  if (!site && !known) return <p className="muted">{tr('Раскрываю контакты Hirify…', 'Revealing the contacts on Hirify…')}</p>;
  const contacts = known?.contacts ?? [];
  const title = d.result.vacancy.position || d.result.vacancy.title;
  return (
    <>
      {contacts.length > 0 && (
        app?.readyAt
          ? <TelegramSend key={d.sessionId} sessionId={d.sessionId} onChange={(a) => (a.status === 'applied' ? onSent(a) : onApp(a))} />
          : <p className="banner info small">
              {contacts.map((c, n) => {
                const tg = telegramUsername(c);
                const web = /^https?:\/\//.test(c);
                const address = c.replace(/^mailto:/i, '');
                const mail = !web && /^[^\s@/:]+@[^\s@/:]+$/.test(address);
                const href = tg ? `https://t.me/${tg}` : web ? c : mail ? `mailto:${address}` : undefined;
                const link = href && (mail ? <a href={href}>{address}</a> : <a href={href} target="_blank" rel="noopener">{tg ? `✈ @${tg}` : c}</a>);
                return <span key={n}>{n > 0 && ', '}{link || c}</span>;
              })}:{' '}
              {tr('отправка резюме откроется здесь, когда его правки приняты: «Разбор», пункт 10, затем «Принять все правки».', 'sending the resume opens here once its changes are accepted: «Analysis», line 10, then “Accept all changes”.')}
            </p>
      )}
      {site ? <Site url={site} id={id} sessionId={d.sessionId} app={app} onApp={onApp} onSent={onSent} />
        : !contacts.length && <HirifyApply id={id} slug={slug} title={title} onSent={onSent} />}
    </>
  );
}

/** The employer's page: in a frame when it lets one, else a button to open it; above it the form's answers and the sent mark. */
function Site({ url, id, sessionId, app, onApp, onSent }: { url: string; id: string; sessionId: string; app: Application | null; onApp: (a: Application | null) => void; onSent: (a: Application | null) => void }) {
  /** Shown inside; false: the site forbids it, null not known (the check failed): the button, nothing said. */
  const [frame, setFrame] = useState<boolean | null>();
  const [prep, setPrep] = useState<PreparedForm>();
  // On the site alone: the analysis's id changing (the companion took it over) must not reload a form being filled in.
  useEffect(() => {
    let live = true;
    setFrame(undefined);
    void frameOf(url).then((f) => live && setFrame(f ?? null));
    return () => void (live = false);
  }, [url]);
  useEffect(() => {
    let live = true;
    // The laptop's forms prepared ahead, as the companion has them now (the phone's copy waits for a full sync); one the
    // laptop is still making comes within 5 minutes, asked every 20 s.
    let timer: ReturnType<typeof setTimeout> | undefined;
    setPrep(undefined);
    const since = Date.now();
    const ask = () => void loadSettings()
      .then((s) => request<{ preps: PreparedForm[] }>(s, '/form-preps/list', {}))
      .then((r) => {
        if (!live) return;
        const p = prepForUrl(r.preps, url, id) ?? prepForUrl(r.preps, url, sessionId);
        if (p) setPrep(p);
        else if (Date.now() - since < 5 * 60_000) timer = setTimeout(ask, 20_000);
      }, (e) => void (live && logProblem('prepared form not read', e, { site: hostOf(url) })));
    ask();
    return () => ((live = false), clearTimeout(timer));
  }, [url, id, sessionId]);
  return (
    <>
      <div className="row apply-bar">
        <a href={url} target="_blank" rel="noopener">{hostOf(url)} ↗</a>
        <AppliedButton sessionId={sessionId} app={app} stay onChange={(a) => (a?.status === 'applied' ? onSent(a) : onApp(a))} />
      </div>
      <PreparedLine prep={prep} />
      {frame !== undefined && !frame && (
        <p className="banner info small">
          {frame === false && tr('Сайт не даёт показать себя внутри приложения.', 'The site does not let itself be shown inside the app.')}{' '}
          <a className="button primary" href={url} target="_blank" rel="noopener">{tr('Открыть сайт работодателя', 'Open the employer’s site')} ↗</a>
        </p>
      )}
      {/* Another site in our page: it may not take our page away (no top navigation); its own windows open as usual. */}
      {frame && <iframe className="hirify-frame" src={url} title={hostOf(url)} sandbox="allow-scripts allow-same-origin allow-forms allow-modals allow-popups allow-popups-to-escape-sandbox allow-downloads allow-storage-access-by-user-activation" />}
    </>
  );
}
