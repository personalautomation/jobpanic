// The score's card, opened by itself when an analysis is shown in the side panel, goes onto the job page, at its right edge
// beside the panel (the user's decision, 2026-12-17): in the panel it would cover the banners under the vacancy's title.
// A hover or a click on the ring still opens it in the panel, where it can be disputed (lib/Disputable.tsx).
import type { ScorePoint } from '../../shared/analysis.ts';
import { logProblem } from './problems.ts';

/** The analyses whose card was put on a page: once each, not again when the panel comes back from ☰ or after ✕. */
const put = new Set<string>();

export interface PageCard {
  points: { text: string; tone?: ScorePoint['tone'] }[];
  calculation: string[];
  /** How long it stays, unless the mouse is over it or it was clicked. */
  ms: number;
  close: string;
}

/** Puts the card onto the tab's page; false when the page takes no script (a Chrome page, the store). */
export async function scoreOnPage(tabId: number, id: string, card: PageCard): Promise<boolean> {
  if (put.has(id)) return true;
  put.add(id);
  try {
    await browser.scripting.executeScript({ target: { tabId }, func: showCard, args: [card] });
    return true;
  } catch (e) {
    void logProblem('score card not put on the page', e, { expected: true });
    return false;
  }
}

/** Runs inside the job page: self-contained. Its own shadow root, so the page's styles do not reach it. */
function showCard(card: PageCard) {
  const ID = 'jobpanic-score';
  document.getElementById(ID)?.remove();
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
    button { float: right; margin: -4px -4px 0 8px; border: none; background: none; color: ${muted}; font-size: 16px; cursor: pointer; }`;
  const box = document.createElement('div');
  box.className = 'card';
  const close = document.createElement('button');
  close.textContent = '✕';
  close.title = card.close;
  close.onclick = () => host.remove();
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
  root.append(style, box);
  document.documentElement.append(host);
  // Gone after its time, a second after the mouse left, never once clicked (kept until ✕).
  let pinned = false;
  let timer = setTimeout(() => host.remove(), card.ms);
  box.onmouseenter = () => clearTimeout(timer);
  box.onmouseleave = () => !pinned && (timer = setTimeout(() => host.remove(), 1000));
  box.onmousedown = () => ((pinned = true), clearTimeout(timer));
  // Another job on the same page (a list's site moves without a reload): this card is not its.
  const at = location.href;
  const moved = setInterval(() => location.href !== at && (host.remove(), clearInterval(moved)), 1000);
}
