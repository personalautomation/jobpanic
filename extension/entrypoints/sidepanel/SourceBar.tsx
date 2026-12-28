import { useEffect, useRef, useState } from 'react';
import { useWaited } from '../../lib/use-waited.ts';
import { tr } from '../../../shared/i18n.ts';
import { isGmail } from '../../../shared/mail.ts';
import type { SourceResult } from '../../../shared/source.ts';
import { type AnalyzeResponse, CompanionOffline } from '../../lib/companion.ts';
import { logProblem } from '../../lib/problems.ts';
import { type PageCapture } from '../../lib/extract.ts';
import { saveSource } from '../../lib/engine-client.ts';
import { type OpenedFrom, findSource, openSourceTab } from '../../lib/source.ts';
import { hirifySlug } from '../../lib/hirify.ts';
import { TAB_ID } from './tab.ts';
import { canonicalUrl, hostOf, withoutRole } from '../../../shared/urls.ts';
import { loadSettings } from '../../lib/settings.ts';
import type { Link } from './Analysis.tsx';
import { messageOf } from '../../../shared/problems.ts';
import { ON_PHONE } from '../../lib/platform.ts';

/** Searched for, or being searched for now. */
export const searchedSources = new Set<string>();
/** Of those, not searched to the end (the companion was off), nothing saved: the next ↻ searches again, not the return from ☰. */
export const unfinishedSources = new Set<string>();

/**
 * Original posting: on this tab (opened from an aggregator) says where it came from; otherwise shows
 * the saved search result, or runs the search once per analysis and opens the original in a new tab.
 */
export function SourceBar({ d, page, link, from }: { d: AnalyzeResponse; page: PageCapture; link: Link; from?: OpenedFrom }) {
  const [r, setR] = useState<SourceResult | null>(d.source);
  const [progress, setProgress] = useState('');
  useWaited('original posting', !!progress && 'search', { failed: r?.status === 'error' });
  // The same analysis before and after the companion gave it a session id: the search goes on.
  const key = d.clientId ?? d.sessionId;
  const shownKey = useRef('');
  // A new analysis is searched for at once; a repeat may have been searched (and paid for) already, only the
  // companion knows for sure.
  const ready = !d.cached || link === 'ok';
  useEffect(() => {
    if (shownKey.current !== key || d.source) setR(d.source);
    shownKey.current = key;
    if (from || d.source || !ready || searchedSources.has(key)) return;
    searchedSources.add(key);
    (async () => {
      const s = await loadSettings();
      if (!s.findSource) return;
      // Hirify itself knows it: the button below asks for it (HirifyOriginal).
      if (s.hirifyKey && hirifySlug(page.url)) return;
      // A letter offering a job (the Hirify window's queue): the recruiter's own text, no posting of it to find.
      if (isGmail(page.url)) return;
      setProgress(tr('Ищу первоисточник вакансии…', 'Looking for the original posting…'));
      const res = await findSource(s, d, page, setProgress);
      setProgress('');
      setR(res);
      saveSource(key, res);
      if (res.status === 'found' && res.url) await openSourceTab(res.url, key, res.similarity, page.url);
    })().catch((e) => {
      if (e instanceof CompanionOffline) unfinishedSources.add(key);
      void logProblem('source search', e, { sessionId: key });
      setProgress('');
      setR({ status: 'error', error: messageOf(e), checkedAt: new Date().toISOString() });
    });
  }, [key, ready, d.source, from]);

  /** In the tab, never in the panel itself; a click with a modifier is the browser's (a new tab, a window). */
  const toTab = (e: React.MouseEvent, url: string) => {
    // The phone's tab is a hidden page (docs/mobile.md): the link opens as a link.
    if (!TAB_ID || ON_PHONE || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    void browser.tabs.update(TAB_ID, { url });
  };
  if (from?.byLink)
    return (
      <div className="banner source small">
        {/* Its link: the way back to the posting from its form (`…/apply`), once the Hirify block is gone (RevealedInfo). */}
        📍 <a href={from.url} onClick={(e) => toTab(e, from.url)}>{tr('Ссылка этой вакансии', 'The link of this vacancy')}</a> {tr(`из ${from.via}; текст на странице другой. Анализ этой страницы привязан к той же вакансии.`, `from ${from.via}; the page's text differs. The analysis of this page is linked to the same vacancy.`)}
      </div>
    );
  // The very page its analysis was made on (a LinkedIn job or post) is no original found from it.
  if (from && !(from.page && canonicalUrl(withoutRole(from.page)) === canonicalUrl(page.url)))
    return (
      <div className="banner source">
        📍 {tr('Первоисточник вакансии', 'The original posting')}
        {tr(`, найден с ${from.via}`, `, found from ${from.via}`)}
        {from.similarity !== undefined && tr(` (совпадение текста ${from.similarity}%)`, ` (text match ${from.similarity}%)`)}. {tr('Откликайтесь здесь.', 'Apply here.')}
      </div>
    );
  if (progress) return <div className="banner info small"><span className="spinner-inline" /> {progress}</div>;
  if (!r) return null;
  const open = (url: string, similarity?: number) => (e: React.MouseEvent) => {
    e.preventDefault();
    openSourceTab(url, key, similarity, page.url);
  };
  if (r.status === 'already_source')
    return (
      <div className="banner source small">
        ✓ {tr('Это первоисточник вакансии', 'This is the original posting')} (
        {r.method === 'ats-host' ? tr('система подбора компании', 'the company’s applicant tracking system') : tr('сайт компании', 'the company site')}).
      </div>
    );
  if (r.status === 'found' && r.url)
    return (
      <div className="banner source small">
        ↗ {tr('Первоисточник', 'Original posting')}: <a href="#" onClick={open(r.url, r.similarity)}>{hostOf(r.url)}</a> ({tr('совпадение текста', 'text match')} {r.similarity}%).
      </div>
    );
  if (r.status === 'candidates' && r.candidates?.length)
    return (
      <div className="banner info small">
        {tr('Возможно, первоисточник (не уверен)', 'Possibly the original posting (not sure)')}:{' '}
        {r.candidates.slice(0, 3).map((c, i) => (
          <span key={c.url}>
            {i > 0 && ', '}
            {/* Not linked to this analysis: it may be another vacancy. */}
            <a href={c.url} target="_blank" rel="noreferrer">{hostOf(c.url)}</a> {c.similarity}%
          </span>
        ))}
      </div>
    );
  if (r.status === 'not_found')
    return (
      <div className="banner info small">
        {tr('Первоисточник не найден', 'Original posting not found')}{r.companyWebsite ? <>; {tr('сайт компании', 'company site')}: <a href={r.companyWebsite} target="_blank" rel="noreferrer">{hostOf(r.companyWebsite)}</a></> : ''}.
      </div>
    );
  if (r.status === 'error') return <div className="banner info small">{tr('Поиск первоисточника не удался', 'The original posting search failed')}: {r.error}</div>;
  return null;
}
