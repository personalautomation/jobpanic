// «✍ Вставить» beside each optional field that has a prepared answer (the user's decision, 2026-12-25: only the required
// ones and those of `always` in form-recorder.ts are filled in by themselves, docs/forms.md). Runs inside the recorder (form-recorder.ts). The buttons are not put into the form: the
// site's own scripts draw it anew and its text is read for the questions. Each is over the page, in a closed shadow root, which form-scan.ts does not see.
import { answerText } from '../../shared/forms.ts';
import { tr } from '../../shared/i18n.ts';
import type { PreparedField } from '../../shared/form-prep.ts';
import { COLORS } from './form-fill.ts';
import { DIALOG, OFFER, type Found, closest, isInside, shown } from './form-scan.ts';

const HEIGHT = 22;
/** How often the buttons follow a page that changed without scrolling. */
const FOLLOW_MS = 300;

/** `field`: what is seen of it; `up`: how far above its top the button goes. */
interface Offer { host: HTMLElement; field: Element; up: number; prepared: PreparedField }
/** By the field's box. */
const offers = new Map<Element, Offer>();
let timer: ReturnType<typeof setInterval> | undefined;

/** Of a label over several lines the first one: around them all there is place it does not take (a block in it leaves empty ones). */
const rectOf = (el: Element) => [...el.getClientRects()].find((r) => r.width > 0) ?? el.getBoundingClientRect();

/** The field is in sight where its button goes: not scrolled out of its dialog, nor under a list, a header or another dialog. */
function inSight(field: Element, r: DOMRect): boolean {
  const over = document.elementsFromPoint(r.right - 12, r.top + Math.min(r.height / 2, HEIGHT / 2)).find((e) => !e.hasAttribute(OFFER));
  // Of a field in a shadow root the page gives only the host.
  return !!over && (isInside(over, field) || (isInside(field, over) && !over.contains(field)));
}

function place() {
  // Read first, written after: one layout for all.
  const at = [...offers.values()].map(({ host, field, up }) => {
    const r = rectOf(field);
    return { host, top: r.top - up, right: document.documentElement.clientWidth - r.right, seen: inSight(field, r) };
  });
  for (const { host, top, right, seen } of at) {
    host.style.top = `${top}px`;
    host.style.right = `${Math.max(0, right)}px`;
    host.style.display = seen ? 'block' : 'none';
  }
}

function button(f: Found, p: PreparedField, onPress: () => void): Offer {
  const host = document.createElement('div');
  host.setAttribute(OFFER, '');
  host.popover = 'manual'; // over a dialog too, wherever it is moved to
  host.style.cssText = `all:initial;position:fixed;inset:auto;margin:0;padding:0;border:0;background:none;overflow:visible;height:${HEIGHT}px;display:none;`;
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
  // Outside a modal dialog nothing can be pressed, or the press closes it.
  (closest(f.box, DIALOG) ?? document.documentElement).append(host);
  host.showPopover();
  // A control hidden under its drawn copy (or a dot) has no place of its own: its label's, its copy's or its block's.
  const el = f.els[0]!;
  const field = [f.box, ...((el as HTMLInputElement).labels ?? []), el.nextElementSibling, el.parentElement].find((x) => x && shown(x) && x.getBoundingClientRect().width > 24) ?? f.box;
  const { width, height } = rectOf(field);
  // On the question's line; without one over the field's edge, which is empty; a narrow box ("Remote") is not to be covered.
  const up = width < 200 ? HEIGHT : p.type === 'checkbox' || height > el.getBoundingClientRect().height + 16 ? 0 : HEIGHT / 2;
  return { host, field, up, prepared: p };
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
