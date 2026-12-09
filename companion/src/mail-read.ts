import { HIRIFY_BOT_URL, TELEGRAM_LETTER, inTelegram } from '../../shared/mail.ts';
import type { HirifySkipped } from '../../shared/telegram.ts';
import type { Letter } from './mail-state.ts';

/**
 * A message of Hirify's bot as a letter (its news of an application: a refusal, an invitation), the user's decision,
 * 2026-12-05: its own thread, `tg-<message id>` (`inTelegram`). Its links are put in its text: a refusal names
 * hirify.me/applications/<id>, so its vacancy is found as for Hirify's letters (`hirifyOf`). One linked to nothing cannot
 * be linked by hand (the user's decision, 2026-12-05: it links by itself or through a question; the rest stays in Telegram).
 */
export function telegramLetter(m: HirifySkipped): Letter {
  const id = `${TELEGRAM_LETTER}${m.messageId}`;
  const links = m.links.filter((u) => !m.text.includes(u));
  return {
    id, threadId: id, url: HIRIFY_BOT_URL, date: m.at, from: 'Hirify (Telegram @hirifyme_bot)', to: [],
    subject: m.text.split('\n')[0]!.trim(), text: [m.text, ...links].join('\n'), attachments: [], sent: false,
  };
}

/** Sent by Hirify from its own address. */
export const byHirifyMail = (from: string) => /@hirify\.me\b/i.test(from);
export const isHirify = (l: Letter) => byHirifyMail(l.from) || inTelegram(l.id);

// ---- Reading

const day = (d: Date) => `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;

/** A search for each day from `from` to today; the last one has no end. */
export function daySearches(from: Date, now: Date): string[] {
  const out: string[] = [];
  for (const d = new Date(from.getFullYear(), from.getMonth(), from.getDate()); ; ) {
    const after = day(d);
    d.setDate(d.getDate() + 1);
    if (d > now) return [...out, `after:${after}`];
    out.push(`after:${after} before:${day(d)}`);
  }
}

/** Gmail's date, else its internal time; a letter without either is dated now rather than stopping the check for good. */
const dateOf = (m: any): string => {
  const t = [m.date, m.internalDate && Number(m.internalDate)].flatMap((x) => (x ? [new Date(x)] : [])).find((d) => !Number.isNaN(d.getTime()));
  return (t ?? new Date()).toISOString();
};

export const readThread = (data: any): Letter[] | null =>
  Array.isArray(data?.messages)
    ? data.messages.map((m: any): Letter => ({
        id: m.id, threadId: m.threadId, url: m.viewUrl ?? '', date: dateOf(m), from: m.sender ?? '',
        to: [...(m.toRecipients ?? []), ...(m.ccRecipients ?? [])], subject: m.subject ?? '', text: m.plaintextBody ?? m.snippet ?? '',
        attachments: (m.attachments ?? []).map((a: any) => a.filename).filter(Boolean), sent: !!m.labelIds?.includes('SENT'),
      }))
    : null;

export const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));
