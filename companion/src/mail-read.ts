import { HIRIFY_BOT_URL, TELEGRAM_LETTER, inTelegram } from '../../shared/mail.ts';
import type { HirifySkipped } from '../../shared/telegram.ts';
import fs from 'node:fs';
import { tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';
import type { Gmail } from './gmail.ts';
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
        ...(invitesOf(m).length && { invites: invitesOf(m) }),
      }))
    : null;

export const chunks = <T>(list: T[], size: number): T[][] => Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

// ---- Calendar invitations (the user's decision, 2026-12-09)
// An invitation of Teams, Zoom or Google Calendar often has its time only in the attached .ics, none in the text: the
// companion downloads it and adds its time to the letter's text as one line, so the model reads it as the letter's own
// (`meeting`) and the saved letter keeps it (its facts read again from the saved text find it too).

const isInvite = (a: any): boolean => typeof a?.id === 'string' && (/^text\/calendar\b/i.test(a.mimeType ?? '') || /\.ics$/i.test(a.filename ?? ''));
const invitesOf = (m: any): NonNullable<Letter['invites']> =>
  (m.attachments ?? []).filter(isInvite).map((a: any) => ({ id: a.id, filename: a.filename ?? 'invite.ics', mimeType: a.mimeType ?? 'text/calendar' }));

/** The line an invitation adds to its letter: when its event starts (as written, with its time zone), and whether it is cancelled; null without a start. */
export function inviteLine(ics: string, filename: string): string | null {
  const lines = ics.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const event = lines.slice(lines.findIndex((l) => /^BEGIN:VEVENT/i.test(l)));
  const prop = (name: string, from = lines) => from.find((l) => new RegExp(`^${name}[;:]`, 'i').test(l));
  const start = event[0] && /^BEGIN:VEVENT/i.test(event[0]) ? prop('DTSTART', event) : undefined;
  // A parameter's value may be quoted, with colons inside: TZID="(UTC+00:00) Dublin, Edinburgh, Lisbon, London".
  const m = start?.match(/^DTSTART((?:;(?:[^:;"]|"[^"]*")*)*):(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})\d{0,2}(Z?))?\s*$/i);
  if (!m) return null;
  const [, params, y, mo, d, h, mi, utc] = m;
  const tz = params!.match(/;TZID=(?:"([^"]*)"|([^;]+))/i);
  const zone = tz?.[1] ?? tz?.[2];
  const when = !h ? `${y}-${mo}-${d}` : utc ? `${y}-${mo}-${d}T${h}:${mi}:00Z` : `${y}-${mo}-${d}T${h}:${mi} (${zone ? `time zone: ${zone}` : 'no time zone'})`;
  const cancelled = /^METHOD:CANCEL/i.test(prop('METHOD') ?? '') || /^STATUS:CANCELLED/i.test(prop('STATUS', event) ?? '');
  return `Calendar invitation attached (${filename.replace(/[\r\n]/g, ' ').slice(0, 80)}): starts ${when}${cancelled ? ', cancelled' : ''}`;
}

/** Where claude -p saved a downloaded attachment: only a file of its own tool results (the text before it names the file, written by strangers). */
const SAVED = /\[Resource from [^\]]*\] Binary content \([^)]*\) saved to (\/[^\s]*\/\.claude\/projects\/[^\s/]+\/[^\s/]+\/tool-results\/mcp-[\w-]+-blob-[\w-]+\.bin)\s*$/;

function readDownloaded(data: unknown): string | null {
  const text = typeof data === 'string' ? data : JSON.stringify(data ?? '');
  const file = text.match(SAVED)?.[1];
  if (!file) return /BEGIN:VCALENDAR/i.test(text) ? text : null;
  try {
    return fs.readFileSync(file, 'utf8');
  } catch {
    return null;
  } finally {
    fs.rmSync(file, { force: true });
  }
}

/**
 * Adds the time of each calendar invitation attached to the letters `wanted` takes to their texts: one run of the
 * connector for all. What fails leaves the letter as it is, said in `problems`.
 */
export async function addInvites(gmail: Gmail, letters: Letter[], wanted: (l: Letter) => boolean, problems: string[]): Promise<number | null> {
  const asked = letters.filter(wanted).flatMap((l) => (l.invites ?? []).map((a) => ({ l, a })));
  if (!asked.length) return null;
  try {
    const run = await gmail('download_gmail_attachment', asked.map(({ l, a }) => ({ messageId: l.id, attachmentId: a.id, filename: a.filename, mimeType: a.mimeType })));
    run.results.forEach((r, i) => {
      const { l, a } = asked[i]!;
      const line = 'data' in r ? inviteLine(readDownloaded(r.data) ?? '', a.filename) : null;
      if (line) l.text = `${l.text}\n\n${line}`;
      else problems.push(`${tr('Приглашение в календарь не прочитано', 'A calendar invitation was not read')}: ${l.subject}${'error' in r ? ` (${r.error})` : ''}`);
    });
    return run.costUsd;
  } catch (e) {
    problems.push(`${tr('Приглашения в календарь не прочитаны', 'The calendar invitations were not read')}: ${messageOf(e)}`);
    return null;
  }
}
