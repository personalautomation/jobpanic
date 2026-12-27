// The cover letter into a file field of the form (the user's request, 2026-12-27; docs/forms.md): never without the user having
// seen it. A dialog on the page shows its text, to correct too; "Attach" makes the file of it. Runs inside the recorder
// (form-recorder.ts); like the buttons of form-offer.ts it is in a closed shadow root, so it is no part of the form read or saved.
import { tr } from '../../shared/i18n.ts';
import { DIALOG, OFFER, closest, shown, squeeze } from './form-scan.ts';

/** "Enter manually" (Greenhouse), "Write it here instead": the button beside a file field that gives a text field in its place. */
const AS_TEXT = /^(?:or )?(?:enter (?:it )?manually|paste|(?=\S+ \S)(?:enter|write|type|paste)(?: it| text| your)?(?: cover letter)?(?: here| in)?(?: instead)?|ввести (?:вручную|текст)|написать (?:текст|вручную))$/i;

export const isAsText = (label: string) => AS_TEXT.test(label.trim());

/** That button of this file field, never one that may send the form, nor another file field's. */
export function asTextButton(input: Element): HTMLElement | undefined {
  for (let el = input.parentElement, up = 0; el && up < 8; el = el.parentElement, up++) {
    if (el.querySelectorAll('input[type="file"]').length > 1) return undefined;
    const b = [...el.querySelectorAll<HTMLElement>('button, [role="button"]')].find((x) => isAsText(squeeze(x.innerText, 60)) && shown(x) && !(x instanceof HTMLButtonElement && x.type === 'submit' && x.form));
    if (b) return b;
  }
  return undefined;
}

let close: (() => void) | undefined;
/** The dialog goes, as when the panel closes or the tab leaves the vacancy: nothing was decided. */
export const closeLetter = () => close?.();

/** The text to attach, corrected or not; null: the user does not want it; undefined: closed by us. */
export function askLetter(field: Element, text: string): Promise<string | null | undefined> {
  closeLetter();
  return new Promise((resolve) => {
    const host = document.createElement('div');
    host.setAttribute(OFFER, '');
    host.popover = 'manual';
    host.style.cssText = 'all:initial;position:fixed;inset:0;margin:auto;padding:0;border:0;width:min(620px,92vw);height:fit-content;max-height:92vh;background:none;';
    const root = host.attachShadow({ mode: 'closed' });
    const style = document.createElement('style');
    style.textContent = `
      .box { outline: none; box-sizing: border-box; background: #fff; color: #1d1d1f; border: 1px solid #c7c7cc; border-radius: 10px; padding: 14px 16px;
        box-shadow: 0 0 0 100vmax rgba(0,0,0,.35), 0 8px 30px rgba(0,0,0,.3); font: 14px/1.5 system-ui, sans-serif; }
      b { display: block; margin-bottom: 8px; }
      textarea { box-sizing: border-box; width: 100%; height: min(380px, 60vh); padding: 8px; border: 1px solid #c7c7cc; border-radius: 6px; font: inherit; color: inherit; background: #fff; resize: vertical; }
      .row { display: flex; justify-content: flex-end; gap: 8px; margin-top: 10px; }
      button { font: inherit; padding: 5px 14px; border: 1px solid #c7c7cc; border-radius: 6px; background: #f2f2f7; color: inherit; cursor: pointer; }
      .primary { background: #0a66d8; border-color: #0a66d8; color: #fff; }`;
    const box = document.createElement('div');
    box.className = 'box';
    box.setAttribute('role', 'dialog');
    box.tabIndex = -1;
    const title = document.createElement('b');
    title.textContent = `JobPanic: ${tr('приложить это cover letter файлом?', 'attach this cover letter as a file?')}`;
    const area = document.createElement('textarea');
    area.value = text;
    const row = document.createElement('div');
    row.className = 'row';
    const done = (r: string | null | undefined) => {
      close = undefined;
      host.remove();
      resolve(r);
    };
    const button = (label: string, className: string, on: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = className;
      b.textContent = label;
      b.addEventListener('click', (e) => e.isTrusted && on());
      return b;
    };
    const attach = button(`📎 ${tr('Приложить', 'Attach')}`, 'primary', () => area.value.trim() && done(area.value.trim()));
    row.append(button(tr('Не прикладывать', 'Do not attach'), '', () => done(null)), attach);
    box.append(title, area, row);
    root.append(style, box);
    close = () => done(undefined);
    // The page hears nothing of it: a press outside its own dialog would close that one, a key may be its shortcut.
    for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'keydown', 'keyup', 'keypress', 'input', 'focusin', 'focusout']) host.addEventListener(type, (e) => e.stopPropagation());
    host.addEventListener('keydown', (e) => e.key === 'Escape' && done(null));
    // Outside a modal dialog of the page nothing can be pressed.
    (closest(field, DIALOG) ?? document.documentElement).append(host);
    host.showPopover();
    box.focus(); // not the button: it may open while the user types, and the next Enter would attach a letter not read
  });
}

/** What the PDF's own fonts have beyond Latin-1 (WinAnsi). */
const WIN: Record<string, number> = { '€': 0x80, '‚': 0x82, '„': 0x84, '…': 0x85, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '–': 0x96, '—': 0x97, '™': 0x99, 'Š': 0x8a, 'Œ': 0x8c, 'Ž': 0x8e, 'š': 0x9a, 'œ': 0x9c, 'ž': 0x9e, 'Ÿ': 0x9f };
const SIZE = 11;
const LEADING = 16;
const [W, H, MARGIN] = [595, 842, 64];

/** The text as a plain PDF (A4, Helvetica) in base64; null when its font lacks a letter (Cyrillic). `width`: of a text, in points. */
export function letterPdf(text: string, width: (s: string) => number): string | null {
  const encoded = [...text.replace(/\r/g, '').replace(/[\t\u00a0\u202f]/g, ' ').replace(/[\u2010\u2011\u2212]/g, '-').replace(/→/g, '->')].map((c) => {
    const n = WIN[c] ?? c.codePointAt(0)!;
    return c === '\n' || WIN[c] || (n >= 0x20 && n < 0x7f) || (n > 0xa0 && n <= 0xff) ? String.fromCharCode(n) : null;
  });
  if (encoded.includes(null)) return null;
  // Measured as written, printed as encoded: the same number of characters.
  const byCode = new Map(Object.entries(WIN).map(([c, n]) => [String.fromCharCode(n), c]));
  const wide = (s: string) => width([...s].map((c) => byCode.get(c) ?? c).join('')) > W - 2 * MARGIN;
  const lines = encoded.join('').split('\n').flatMap((p) => {
    const out = [''];
    for (const word of p.trimEnd().split(' ')) {
      const line = out.at(-1)!;
      if (line && wide(`${line} ${word}`)) out.push(word);
      else out[out.length - 1] = line ? `${line} ${word}` : word;
    }
    return out;
  });
  const perPage = Math.floor((H - 2 * MARGIN) / LEADING);
  const pages: string[] = [];
  for (let i = 0; i < lines.length; i += perPage)
    pages.push(`BT /F1 ${SIZE} Tf ${LEADING} TL ${MARGIN} ${H - MARGIN} Td\n${lines.slice(i, i + perPage).map((l) => `(${l.replace(/[\\()]/g, '\\$&')}) Tj T*`).join('\n')}\nET`);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    ...pages.flatMap((p, i) => [
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + i * 2} 0 R >>`,
      `<< /Length ${p.length} >>\nstream\n${p}\nendstream`,
    ]),
  ];
  let pdf = '%PDF-1.4\n';
  const at = objects.map((o, i) => {
    const start = pdf.length;
    pdf += `${i + 1} 0 obj\n${o}\nendobj\n`;
    return start;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return btoa(pdf);
}

/** The file to attach: a PDF, or plain text in a language the PDF's font lacks. */
export function letterFile(text: string): { name: string; data: string } {
  const ctx = new OffscreenCanvas(1, 1).getContext('2d')!;
  ctx.font = `${SIZE}px Helvetica, Arial, sans-serif`;
  const pdf = letterPdf(text, (s) => ctx.measureText(s).width);
  if (pdf) return { name: 'Cover letter.pdf', data: pdf };
  return { name: 'Cover letter.txt', data: btoa([...new TextEncoder().encode(text)].map((b) => String.fromCharCode(b)).join('')) };
}
