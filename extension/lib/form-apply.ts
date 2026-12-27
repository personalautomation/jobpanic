// Runs in a page the background opened to prepare its form (lib/form-prep.ts): reads the fields as the recorder does
// (form-scan.ts), and when there is no form yet, finds the button that leads to it ("Apply"). Nothing is typed here; lists are opened to read their options.
import { readLists } from './form-lists.ts';
import { type Found, type Picked, closest, offPage, pageText, scan, shown, squeeze, veils } from './form-scan.ts';

export interface PrepScan {
  fields: Found['field'][];
  /** What this frame says, cut: the language of the answers is told by it. */
  text: string;
  /** The page's way to the form, when this frame has no form: a link to open, or a button (pressed when `click`). */
  apply?: { href?: string };
  /** Parts of the page that load only once seen were told to load now: to be read again. */
  woken?: boolean;
}

/** Parts that load only once seen, which never happens in a tab in the back: Teamtailor's form is one (careers.modash.io, 2026-12-24). */
function wake(): boolean {
  const lazy = document.querySelectorAll('turbo-frame[loading="lazy"], iframe[loading="lazy"]');
  lazy.forEach((el) => el.setAttribute('loading', 'eager'));
  return lazy.length > 0;
}

const APPLY =
  /^(?:apply|apply now|apply here|apply online|start (?:your )?application|submit (?:your )?(?:application|cv|resume)|i'?m interested|candidat(?:ar|e)(?:-me|-se)?|candidatura(?: espontânea)?|aplicar(?: ahora| agora| ya)?|postuler|bewerben|jetzt bewerben|откликнуться|подать (?:заявку|отклик)|aplikuj)(?:\s+(?:to|for|on|a|à|ao|para|à|esta|este|this|the|our|cette|job|position|role|vacancy|opening|vaga|oferta|offer|now|here|online|já|agora|ahora))*[\s!.→›»>]*$/i;
/** Another way in than the employer's form. */
const NOT_APPLY = /linkedin|indeed|google|xing|seek|glassdoor|hirify|later|save|share|similar|alert|referr?al|friend/i;
/** What may send the application by itself: followed when a link, never pressed. */
const ONE_CLICK = /submit|send|enviar|envoyer|senden|откликнуться|подать|отправить/i;

/** Fields that make a form: three or more (`scan` leaves the site's search out). */
export const isForm = (fields: Found['field'][]) => fields.length >= 3;

const labelOf = (el: HTMLElement) => squeeze(el.innerText || (el as HTMLInputElement).value || el.getAttribute('aria-label') || '', 60);

function applyButton(): HTMLElement | undefined {
  const all = [...document.querySelectorAll<HTMLElement>('a, button, [role="button"], input[type="submit"], input[type="button"]')].filter((el) => {
    const text = labelOf(el);
    return text.length <= 40 && APPLY.test(text) && !NOT_APPLY.test(`${text} ${(el as HTMLAnchorElement).href ?? ''}`) &&
      shown(el) && !veils(el, true) && !offPage(el) && !closest(el, '[id*="cookie" i], [class*="cookie" i], nav, footer');
  });
  // A link opens in this tab (one that opens another tab is followed here too); a button is clicked.
  return all.find((el) => el instanceof HTMLAnchorElement && /^https?:/.test(el.href)) ?? all[0];
}

/** `click`: press the button to the form when there is no form here (a second call, after the first found none). */
export async function scanForPrep(click = false): Promise<PrepScan> {
  const woken = wake();
  // What the user chose in a list or a slider, as the recorder knows it.
  const found = scan((globalThis as { jobpanicForms?: { picked?: Picked } }).jobpanicForms?.picked ?? new WeakMap());
  // Their options are what the model has to choose from (the user's request, 2026-12-24).
  if (!click) await readLists(found);
  const fields = found.map((f) => f.field);
  const page = { fields, text: pageText().slice(0, 5_000), ...(woken && { woken }) };
  if (isForm(fields)) return page;
  const button = applyButton();
  if (!button) return page;
  const text = labelOf(button);
  if (button instanceof HTMLAnchorElement && /^https?:/.test(button.href) && button.href.split('#')[0] !== location.href.split('#')[0]) return { ...page, apply: { href: button.href } };
  // Pressed only when it can only open the form: never in a form, never what may send (one-click applications), never a
  // link to another scheme (mailto:, tel:: a mail client on the desktop).
  const href = button.getAttribute('href');
  const safe = !closest(button, 'form') && !(button as HTMLButtonElement).form && !ONE_CLICK.test(text) && (!(button instanceof HTMLAnchorElement) || !href || /^(#|javascript:|https?:)/i.test(href));
  if (!safe) return page;
  if (click) button.click();
  return { ...page, apply: {} };
}
