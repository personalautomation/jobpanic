// The score's card, opened by itself when an analysis is shown in the side panel, goes onto the job page, at its right edge
// beside the panel (the user's decision, 2026-12-17): in the panel it would cover the banners under the vacancy's title.
// Text selected in it and right-clicked opens the card in the panel with the form of a disagreement on that text
// (`onScoreDisputed`; the form itself is only there: lib/Disputable.tsx).
import type { ScorePoint } from '../../shared/analysis.ts';
import { logProblem, withDetails } from './problems.ts';

export interface PageCard {
  points: { text: string; tone?: ScorePoint['tone'] }[];
  calculation: string[];
  /** The page analysed: not shown, or gone, once the tab is at another (origin and path; a query or hash change keeps it). */
  url: string;
  /** How long it stays, unless the mouse is over it or it was clicked. */
  ms: number;
  close: string;
  /** The analysis, told back with the text disputed. */
  id: string;
  hint: string;
  /** Instead of the hint when the panel does not answer (closed, or at its history or mail). */
  noPanel: string;
}

/** From the card on the page to the panel of its tab: the user disagrees with this text. */
export interface DisputeMessage {
  type: 'dispute-score';
  id: string;
  quote: string;
}

/** Calls back with the text disputed in the card on this tab's page, for this analysis only. */
export function onScoreDisputed(tabId: number, id: string, on: (quote: string) => void): () => void {
  const f = (m: DisputeMessage, sender: { tab?: { id?: number } }, reply: (r: unknown) => void) => {
    if (m?.type !== 'dispute-score' || m.id !== id || sender.tab?.id !== tabId) return;
    on(m.quote);
    reply(true);
  };
  browser.runtime.onMessage.addListener(f);
  return () => browser.runtime.onMessage.removeListener(f);
}

/** Puts the card onto the tab's page; false when the page takes no script (a Chrome page, the store) or is another one now. */
export async function scoreOnPage(tabId: number, card: PageCard): Promise<boolean> {
  try {
    const [r] = await browser.scripting.executeScript({ target: { tabId }, func: showCard, args: [card] });
    return r?.result === true;
  } catch (e) {
    void logProblem('score card not put on the page', withDetails(e instanceof Error ? e : new Error(String(e)), { expected: true }));
    return false;
  }
}

/** Runs inside the job page: self-contained. Its own shadow root, so the page's styles do not reach it. */
function showCard(card: PageCard): boolean {
  const ID = 'jobpanic-score';
  const page = (u: string) => {
    const x = new URL(u);
    return x.origin + x.pathname;
  };
  const mine = page(card.url);
  if (page(location.href) !== mine) return false;
  // The card before, with its timers (`remove` kept on its host).
  (document.getElementById(ID) as (HTMLElement & { gone?: () => void }) | null)?.gone?.();
  const host = document.createElement('div');
  host.id = ID;
  host.style.cssText = 'position:fixed;top:12px;right:12px;z-index:2147483647;';
  const root = host.attachShadow({ mode: 'open' });
  const dark = matchMedia('(prefers-color-scheme: dark)').matches;
  const [bg, fg, muted, line, yes, maybe] = dark ? ['#1c1c1e', '#f2f2f7', '#a1a1a6', '#38383a', '#4cc36b', '#ffb020'] : ['#fff', '#1d1d1f', '#6e6e73', '#e5e5ea', '#1a7f37', '#d98200'];
  const style = document.createElement('style');
  style.textContent = `
    .card { width: min(420px, 40vw); max-height: calc(100vh - 24px); overflow-y: auto; box-sizing: border-box; background: ${bg}; color: ${fg};
      border: 1px solid ${line}; border-radius: 8px; box-shadow: 0 4px 16px rgba(0,0,0,.2); padding: 10px 12px;
      font: 14px/1.5 system-ui, -apple-system, 'Segoe UI', sans-serif; text-align: left; }
    p { margin: 0; } p + p { margin-top: 6px; }
    p[class] { padding: 2px 8px; border-left: 4px solid transparent; border-radius: 3px; }
    .blocker { background: #7a0026; border-color: #4a0016; color: #fff; font-weight: 600; }
    .bad { background: rgba(211,47,47,.18); border-color: #d32f2f; }
    .minus { background: color-mix(in srgb, ${maybe} 16%, transparent); border-color: ${maybe}; }
    .neutral { border-color: ${line}; }
    .plus { background: color-mix(in srgb, ${yes} 12%, transparent); border-color: color-mix(in srgb, ${yes} 55%, transparent); }
    .good { background: color-mix(in srgb, ${yes} 26%, transparent); border-color: ${yes}; font-weight: 600; }
    hr { border: none; border-top: 1px solid ${line}; margin: 10px 0 8px; }
    ol { margin: 0; padding: 0; list-style: none; font-size: 13px; } li + li { margin-top: 2px; }
    .hint { user-select: none; margin-top: 8px; color: ${muted}; font-size: 12.5px; }
    button { float: right; margin: -4px -4px 0 8px; border: none; background: none; color: ${muted}; font-size: 16px; cursor: pointer; }`;
  const box = document.createElement('div');
  box.className = 'card';
  const close = document.createElement('button');
  close.textContent = '✕';
  close.title = card.close;
  close.onclick = () => remove();
  box.append(close);
  for (const x of card.points) {
    const p = document.createElement('p');
    if (x.tone) p.className = x.tone;
    p.textContent = x.text;
    box.append(p);
  }
  if (card.calculation.length) {
    const ol = document.createElement('ol');
    for (const x of card.calculation) {
      const li = document.createElement('li');
      li.textContent = x;
      ol.append(li);
    }
    box.append(document.createElement('hr'), ol);
  }
  const hint = document.createElement('div');
  hint.className = 'hint';
  hint.textContent = card.hint;
  box.append(hint);
  box.oncontextmenu = (e) => {
    // Chrome gives the selection inside a shadow root only from the root itself.
    const sel = (root as unknown as { getSelection?: () => Selection | null }).getSelection?.() ?? getSelection();
    const inside = (n: Node | null | undefined) => !!n && box.contains(n);
    const quote = inside(sel?.anchorNode) && inside(sel?.focusNode) ? sel!.toString().trim() : '';
    if (!quote) return;
    e.preventDefault();
    const send = async () => (globalThis as any).chrome.runtime.sendMessage({ type: 'dispute-score', id: card.id, quote });
    // The panel shows the same card with the form: this one is no longer needed.
    const unheard = () => void (hint.textContent = card.noPanel);
    send().then((ok) => (ok === true ? remove() : unheard()), unheard);
  };
  root.append(style, box);
  document.documentElement.append(host);
  // Gone after its time, a second after the mouse left, never once clicked (kept until ✕).
  // Another job on the same page (a list's site moves without a reload): this card is not its.
  const moved = setInterval(() => page(location.href) !== mine && remove(), 1000);
  const remove = () => (host.remove(), clearInterval(moved), clearTimeout(timer));
  (host as HTMLElement & { gone?: () => void }).gone = remove;
  let pinned = false;
  let timer = setTimeout(remove, card.ms);
  box.onmouseenter = () => clearTimeout(timer);
  box.onmouseleave = () => !pinned && (timer = setTimeout(remove, 1000));
  box.onmousedown = () => ((pinned = true), clearTimeout(timer));
  return true;
}
