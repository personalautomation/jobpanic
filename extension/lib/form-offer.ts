// «✍ Вставить» beside each optional field that has a prepared answer (the user's decision, 2026-12-25: only the required
// ones are filled in by themselves, docs/forms.md). Runs inside the recorder (form-recorder.ts). The buttons are not put into the form: the
// site's own scripts draw it anew and its text is read for the questions. Each is over the page, in a closed shadow root, which form-scan.ts does not see.
import { answerText } from '../../shared/forms.ts';
import { tr } from '../../shared/i18n.ts';
import type { PreparedField } from '../../shared/form-prep.ts';
import { COLORS } from './form-fill.ts';
import { type Found, closest, parents, shown } from './form-scan.ts';

const HEIGHT = 22;
/** How often the buttons follow a page that changed without scrolling. */
const FOLLOW_MS = 300;

interface Offer { host: HTMLElement; field: HTMLElement; clips: Element[]; prepared: PreparedField }
/** By the field's box. */
const offers = new Map<Element, Offer>();
let timer: ReturnType<typeof setInterval> | undefined;

function place() {
  // Read first, written after: one layout for all.
  const at = [...offers].map(([box, o]) => {
    const r = box.getBoundingClientRect();
    // On the question's line (a checkbox has it beside); a box that is the field alone has none: above it.
    const top = o.prepared.type === 'checkbox' || r.height > o.field.getBoundingClientRect().height + 16 ? r.top : r.top - HEIGHT;
    const seen = box.isConnected && shown(box) && o.clips.every((c) => {
      const b = c.getBoundingClientRect();
      return r.top >= b.top - HEIGHT && r.top + HEIGHT <= b.bottom;
    });
    return { host: o.host, top, right: document.documentElement.clientWidth - r.right, seen };
  });
  for (const { host, top, right, seen } of at) {
    host.style.top = `${top}px`;
    host.style.right = `${Math.max(0, right)}px`;
    host.style.visibility = seen ? 'visible' : 'hidden';
  }
}

function button(f: Found, p: PreparedField, onPress: () => void): Offer {
  const host = document.createElement('div');
  host.popover = 'manual'; // over a dialog too, wherever it is moved to
  host.style.cssText = `all:initial;position:fixed;inset:auto;margin:0;padding:0;border:0;background:none;overflow:visible;height:${HEIGHT}px;visibility:hidden;`;
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = `✍ ${tr('Вставить', 'Insert')}`;
  b.title = `JobPanic: ${answerText(p.answer!)}${p.why ? `\n\n${p.why}` : ''}`;
  b.style.cssText = `all:initial;box-sizing:border-box;height:${HEIGHT}px;padding:0 8px;border:1px solid ${COLORS[p.confidence]};border-radius:11px;background:#fff;color:#1d1d1f;font:12px/20px system-ui,sans-serif;white-space:nowrap;cursor:pointer;`;
  host.attachShadow({ mode: 'closed' }).append(b);
  // Not a press outside the page's own dialog (it would close), nor the focus taken from its field.
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) host.addEventListener(type, (e) => e.stopPropagation());
  b.addEventListener('mousedown', (e) => e.preventDefault());
  b.addEventListener('click', (e) => e.isTrusted && onPress());
  // Outside a modal dialog nothing can be pressed.
  (closest(f.box, 'dialog[open]') ?? document.documentElement).append(host);
  host.showPopover();
  const clips = [...parents(f.box)].filter((n) => n !== f.box && !n.matches('body, html') && getComputedStyle(n).overflowY !== 'visible');
  return { host, field: f.els[0]!, clips, prepared: p };
}

/** The buttons for these fields, and no others. */
export function showOffers(list: { f: Found; p: PreparedField }[], onPress: (key: string) => void): void {
  const wanted = new Map(list.map((x) => [x.f.box, x]));
  for (const [box, o] of offers) {
    if (wanted.get(box)?.p === o.prepared && o.host.isConnected) continue;
    o.host.remove();
    offers.delete(box);
  }
  for (const [box, { f, p }] of wanted) if (!offers.has(box)) offers.set(box, button(f, p, () => onPress(p.key)));
  if (offers.size && !timer) {
    timer = setInterval(place, FOLLOW_MS);
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
  } else if (!offers.size && timer) {
    clearInterval(timer);
    timer = undefined;
    removeEventListener('scroll', place, true);
    removeEventListener('resize', place);
  }
  place();
}
