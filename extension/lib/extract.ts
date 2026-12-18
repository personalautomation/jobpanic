import type { PageCapture as SharedCapture } from '../../shared/prompt.ts';

export interface PageCapture extends SharedCapture {
  /** External "apply on company website" link found on the page (LinkedIn), if any. */
  applyUrl?: string;
  /** On a LinkedIn post's own page, without a selection: the post's outside links, decoded, each once (`postJobLink` picks). */
  postLinks?: string[];
}

/**
 * Runs inside the job page via chrome.scripting.executeScript, so it must be self-contained.
 * Order: selected text (any length: the user's choice), LinkedIn job view, known ATS layouts, then the main text of the page.
 */
export function capturePage(withHtml = false): PageCapture {
  const onLinkedIn = location.hostname.endsWith('linkedin.com');
  const text = (el: Element | null | undefined) => ((el as HTMLElement | null)?.innerText ?? '').trim();
  // LinkedIn's new pages (saved posts, 2026-12-04) are shown in a frame of the same site over the feed, which stays in the
  // page unseen: what is shown, and selected, is in the frame.
  // Shown only: it stays hidden in the page after a move inside LinkedIn to a job, and over a post's own page it is
  // there full size but transparent (opacity 0, 2026-12-08: the post itself is in the page).
  const interopFrame = document.querySelector<HTMLIFrameElement>('iframe[data-testid="interop-iframe"]');
  const interop = interopFrame && interopFrame.offsetHeight > 0 && interopFrame.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? interopFrame.contentDocument : null;
  const doc = interop && text(interop.body) ? interop : document;
  const first = (sels: string[]) => {
    for (const s of sels) {
      const el = doc.querySelector(s);
      if (el && text(el)) return el;
    }
    return null;
  };
  // LinkedIn "Apply on company website": an external link, a linkedin redirect, or companyApplyUrl in page data.
  const findApplyUrl = (): string | undefined => {
    const decode = (href: string) => {
      try {
        const u = new URL(href, location.href);
        if (u.hostname.endsWith('linkedin.com')) {
          const inner = u.searchParams.get('url');
          return inner && /^https?:/.test(inner) ? inner : undefined;
        }
        return u.protocol.startsWith('http') ? u.href : undefined;
      } catch {
        return undefined;
      }
    };
    for (const a of doc.querySelectorAll<HTMLAnchorElement>('a[href]')) {
      const label = `${a.innerText} ${a.getAttribute('aria-label') ?? ''}`;
      if (!/apply|подать|откликнуться/i.test(label)) continue;
      const url = decode(a.href);
      if (url && !new URL(url).hostname.endsWith('linkedin.com')) return url;
    }
    const m = doc.documentElement.innerHTML.match(/companyApplyUrl&quot;:&quot;(https?:(?:(?!&quot;)[\s\S])+)&quot;|"companyApplyUrl":"(https?:[^"]+)"/);
    const raw = m?.[1] ?? m?.[2];
    return raw ? raw.replace(/\\u002F/g, '/').replace(/&amp;/g, '&') : undefined;
  };
  // iCIMS: the page itself is only the company's menu and footer, the vacancy is in a frame of the same site
  // (null when it cannot be read).
  const icims = document.querySelector<HTMLIFrameElement>('#icims_content_iframe');
  const frame = icims?.contentDocument;
  const markup = (d: Document) => d.documentElement.outerHTML.replace(/<(script|style|svg|code|template)(?=[\s>/])[\s\S]*?<\/\1>/gi, '');
  const html = () => ([[frame, '#icims_content_iframe'], [interop, 'interop-iframe']] as const).map(([d, name]) => (d ? `${markup(d)}\n<!-- above: ${name} -->\n` : '')).join('').concat(markup(document)).slice(0, 3_000_000);
  // A list of LinkedIn posts (saved items, the feed) is no vacancy's address: a text selected in one post is analysed
  // with that post's own address (the user's request, 2026-12-04). Each post is a block named by its activity urn.
  // The selection, from where it is read: the page, the iCIMS frame, the frame of LinkedIn's new pages when shown.
  const selected = [document, frame, interop].map((d) => d?.getSelection()).find((s) => !!s && !!String(s).trim());
  const selection = String(selected ?? '').trim();
  // Only on a list (the feed, saved items, a search): a job's or a post's own page keeps its address, its own key.
  const postUrl = (): string | undefined => {
    if (!onLinkedIn || /\/jobs\/view\/|currentJobId=|^\/(?:posts|feed\/update)\//.test(location.pathname + location.search)) return undefined;
    const node = selected?.anchorNode;
    const el = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;
    const post = el?.closest('[data-chameleon-result-urn^="urn:li:activity:"], [data-urn^="urn:li:activity:"], [data-id^="urn:li:activity:"]');
    const urn = post && ['data-chameleon-result-urn', 'data-urn', 'data-id'].map((a) => post.getAttribute(a) ?? '').find((v) => v.startsWith('urn:li:activity:'));
    return urn ? `https://www.linkedin.com/feed/update/${urn}/` : undefined;
  };
  const post = postUrl();
  // A post's own page: the outside links of the post itself (LinkedIn's redirect decoded), each once: its text and its
  // link card, never the comments or the page around (in LinkedIn's frame when shown: the feed under it stays in the page).
  // The post: the paragraph's parent around the text box (2026-12-08), on the older pages the text and the card blocks.
  const postLinks = (): string[] | undefined => {
    if (!onLinkedIn || !/^\/(?:posts|feed\/update)\//.test(location.pathname)) return undefined;
    const box = doc.querySelector('[data-testid="expandable-text-box"]');
    const areas = box ? [box.closest('p')?.parentElement ?? box] : [doc.querySelector('.update-components-text'), doc.querySelector('.update-components-article')];
    const out = new Set<string>();
    for (const a of areas.flatMap((el) => [...(el?.querySelectorAll<HTMLAnchorElement>('a[href]') ?? [])])) {
      try {
        let u = new URL(a.href, location.href);
        const inner = u.hostname.endsWith('linkedin.com') ? u.searchParams.get('url') : null;
        if (inner) u = new URL(inner);
        if (u.protocol.startsWith('http') && !/(^|\.)(linkedin\.com|licdn\.com)$/.test(u.hostname)) out.add(u.href.replace(/\/$/, '')); // the text's link and the card's are one
      } catch {
        // not an address
      }
    }
    return [...out];
  };
  // On a list the "Apply" link of the page may be another post's.
  // A post's link opened from here may carry the role of an earlier analysis (withRole): the capture is the post.
  const base = { url: post ?? (onLinkedIn ? location.href.replace(/#role=[^#]*$/, '') : location.href), pageTitle: document.title, html: withHtml ? html() : undefined, applyUrl: onLinkedIn && !post ? findApplyUrl() : undefined, postLinks: selection ? undefined : postLinks() };

  if (onLinkedIn) {
    // The description block: one of the known ones can be just the "About the job" heading while the
    // text sits next to it (LinkedIn changes its markup). From that heading, climb until the block holds
    // more than the heading itself, but not the whole page.
    // The last two: the page LinkedIn shows without a login (the phone's, fetched by the companion: docs/mobile.md).
    const known = ['#job-details', '.jobs-description__content', '.jobs-description-content__text', '.jobs-box__html-content', '.show-more-less-html__markup', '.description__text']
      .flatMap((s) => [...doc.querySelectorAll(s)]);
    const heading = [...doc.querySelectorAll('h1, h2, h3, strong, span')].find((h) => /^(about the job|о вакансии)$/i.test(text(h)));
    let up: Element | null | undefined = heading;
    while (up && up !== doc.body && text(up).length < 300) up = up.parentElement;
    // A known block with real text wins (the climb can reach a pane with "About the company" and perks);
    // the climbed block only when no known block has more than a heading.
    const fullest = (els: Element[]) => els.filter((el) => text(el).length < 30000).sort((a, b) => text(b).length - text(a).length)[0];
    const desc = fullest(known.filter((el) => text(el).length >= 300)) ?? fullest([...known, ...(up && up !== doc.body ? [up] : [])]);
    const top = first([
      '.job-details-jobs-unified-top-card__container--two-pane',
      '.jobs-unified-top-card',
      '.job-details-jobs-unified-top-card__primary-description-container',
      '.jobs-details__main-content > div:first-child',
      '.top-card-layout__entity-info',
    ]);
    const title = text(first(['.job-details-jobs-unified-top-card__job-title', '.jobs-unified-top-card__job-title', '.top-card-layout__title', 'h1']));
    const company = text(first(['.job-details-jobs-unified-top-card__company-name', '.jobs-unified-top-card__company-name', '.topcard__org-name-link']));
    if (selection) return { ...base, title, company, header: text(top), description: selection, source: 'selection' };
    if (desc) return { ...base, title, company, header: text(top), description: text(desc), source: 'linkedin' };
  }

  // The page's own h1 there can be a hidden "Browser not supported".
  const title = text((icims ? frame : document)?.querySelector('h1'));

  // Whatever the user selected is the description (their choice beats any guess about the page).
  if (selection) {
    return { ...base, title, company: '', header: '', description: selection, source: 'selection' };
  }

  // Never the page around the frame: when the frame is empty or cannot be read, so is the description, and the
  // analysis is refused before the model call (tooShort).
  if (icims) return { ...base, title, company: '', header: '', description: text(frame?.querySelector('.iCIMS_JobContent') ?? frame?.body).slice(0, 60000), source: 'ats' };

  // A known ATS block is taken as it is (when short, refused before the model call); the generic ones only with the text itself:
  // on Recruitee `job-description` is the class of the heading alone (2026-12-03).
  const ats = first([
    '[data-automation-id="jobPostingPage"]', // Workday
    '[data-automation-id="jobPostingDescription"]',
    '.job__description', '#content .job-post', '#app_body', // Greenhouse
    '.posting-page', '.section-wrapper.page-full-width', // Lever
    '.ashby-job-posting-right-pane', // Ashby
  ]) ?? [...doc.querySelectorAll('[class*="job-description"], [id*="job-description"]')].find((el) => text(el).length >= 200);
  if (ats) return { ...base, title, company: '', header: '', description: text(ats).slice(0, 60000), source: 'ats' };

  const main = first(['main', 'article', '[role="main"]']) ?? doc.body;
  return { ...base, title, company: '', header: '', description: text(main).slice(0, 60000), source: 'page' };
}
