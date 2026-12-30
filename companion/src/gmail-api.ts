// Gmail with the provider `api`: Gmail's own API with the user's Google login (gmail-auth.ts), no `claude -p`. The same calls and
// answers as the connector's (gmail.ts), so the check, the audit and the letters do not know which one they use. No model
// makes the calls: nothing is ever `unasked`, nothing costs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import { gmailUrl } from '../../shared/mail.ts';
import { tr } from '../../shared/i18n.ts';
import { messageOf } from '../../shared/problems.ts';
import type { Gmail, GmailTool, Input, Returned } from './gmail.ts';
import { accessToken, mailboxAddress } from './gmail-auth.ts';
import { timed } from './perf.ts';

const API = 'https://gmail.googleapis.com/gmail/v1/users/me';
/** Letters of a thread in a search, the newest, as the connector gives. */
const IN_LIST = 5;
const AT_ONCE = 5;
const RETRIES = 4;
/** Gmail's limit is of a minute (6000 units; a thread's list line is 40, a thread read whole 120): a long check waits it out, 2 minutes at most. */
const LIMIT_RETRIES = 8;

/** The request may have been carried out, its answer never came. */
class Lost extends Error {}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** `once`: a draft, a letter or a new label, never repeated unless Gmail refused it (each makes one more). */
async function call(where: string, body?: object, once = false): Promise<any> {
  for (let n = 0, renewed = false; ; n++) {
    const token = await accessToken(renewed && n === 1);
    let r: Response;
    let text: string;
    try {
      r = await fetch(API + where, {
        method: body ? 'POST' : 'GET',
        headers: { authorization: `Bearer ${token}`, ...(body && { 'content-type': 'application/json' }) },
        ...(body && { body: JSON.stringify(body) }),
        signal: AbortSignal.timeout(once ? 300_000 : 60_000),
      });
      text = await r.text();
    } catch (e) {
      if (!once && n < RETRIES) { await pause(500 * 2 ** n); continue; }
      const why = messageOf(e);
      if (body) throw new Lost(tr(`ответа Gmail нет (${why}): проверьте в Gmail, выполнено ли`, `Gmail’s answer is missing (${why}): check in Gmail whether it was done`));
      throw new Error(tr(`Gmail не отвечает: ${why}`, `Gmail does not answer: ${why}`));
    }
    if (r.ok) return text ? JSON.parse(text) : {};
    if (r.status === 401 && !renewed) { renewed = true; n = 0; continue; }
    const limited = r.status === 429 || (r.status === 403 && /rateLimitExceeded|RATE_LIMIT_EXCEEDED/i.test(text));
    if (limited ? n < LIMIT_RETRIES : n < RETRIES && r.status >= 500 && !once) { await pause(Math.min(1000 * 2 ** n, 30_000)); continue; }
    let message = '';
    try {
      message = String(JSON.parse(text).error?.message ?? '');
    } catch {}
    const said = `Gmail ${r.status}: ${message.slice(0, 200)}`;
    if (once && r.status >= 500) throw new Lost(tr(`${said}; проверьте в Gmail, выполнено ли`, `${said}; check in Gmail whether it was done`));
    throw new Error(said);
  }
}

// ---- Reading a letter

interface Part { partId?: string; mimeType?: string; filename?: string; headers?: { name: string; value: string }[]; body?: { attachmentId?: string; data?: string }; parts?: Part[] }
interface Message { id: string; threadId: string; labelIds?: string[]; snippet?: string; internalDate?: string; payload?: Part }

const header = (p: Part | undefined, name: string): string => p?.headers?.find((h) => h.name.toLowerCase() === name.toLowerCase())?.value ?? '';
const parts = (p?: Part): Part[] => (p ? [p, ...(p.parts ?? []).flatMap(parts)] : []);

/** UTF-8, else the charset the part names. */
function decode(data: string, type = ''): string {
  const bytes = Buffer.from(data, 'base64url');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder(type.match(/charset="?([\w-]+)/i)?.[1] ?? 'windows-1252').decode(bytes);
    } catch {
      return bytes.toString('utf8');
    }
  }
}

/** An entity of a letter with a mark: &atilde; = a + its mark. */
const MARKS: Record<string, string> = { grave: '\u0300', acute: '\u0301', circ: '\u0302', tilde: '\u0303', uml: '\u0308', ring: '\u030a', caron: '\u030c', cedil: '\u0327' };
const ENTITIES: Record<string, string> = { nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&', ndash: '–', mdash: '—', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', hellip: '…', bull: '•', middot: '·', euro: '€', pound: '£', ordf: 'ª', ordm: 'º', laquo: '«', raquo: '»', szlig: 'ß', copy: '©', reg: '®', trade: '™', zwnj: '', shy: '' };

/** The text of an HTML letter, each link's address after its words (a letter's application is often named only there). */
export const htmlText = (html: string): string =>
  html
    .replace(/<!--.*?-->|<(style|script|head)\b.*?<\/\1\s*>/gis, '')
    .replace(/\s+/g, ' ')
    .replace(/<a\b[^>]*?\bhref\s*=\s*(?:"(https?:[^"]*)"|'(https?:[^']*)')[^>]*>(.*?)<\/a\s*>/gi, (_, a, b, words) => `${words} (${a ?? b})`)
    .replace(/<(?:br|\/p|\/div|\/tr|\/li|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&(?:#(\d+)|#x([\da-f]+)|(\w+));/gi, (e, d, x, name) => {
      if (name) {
        const [, base, mark] = name.match(/^([a-z])(grave|acute|circ|tilde|uml|ring|caron|cedil)$/i) ?? [];
        return base ? (base + MARKS[mark.toLowerCase()]).normalize('NFC') : (ENTITIES[name.toLowerCase()] ?? e);
      }
      const code = d ? Number(d) : parseInt(x, 16);
      return code <= 0x10ffff ? String.fromCodePoint(code) : e;
    })
    .replace(/[ \t\u200c\u034f]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

/** A long text comes apart from its letter, as a file does: put in its place. */
async function withTexts(m: Message): Promise<Message> {
  for (const p of parts(m.payload))
    if (/^text\/(plain|html)$/.test(p.mimeType ?? '') && !p.filename && p.body?.attachmentId && !p.body.data)
      p.body.data = (await call(`/messages/${m.id}/attachments/${encodeURIComponent(p.body.attachmentId)}`)).data;
  return m;
}

/** The letter's words: the plain text, else the HTML's. */
function bodyOf(m: Message): string {
  const texts = (type: string) => parts(m.payload).filter((p) => p.mimeType === type && !p.filename && p.body?.data).map((p) => decode(p.body!.data!, header(p, 'Content-Type')));
  const plain = texts('text/plain').join('\n').trim();
  return plain || htmlText(texts('text/html').join('\n'));
}

/** The addresses of a To or Cc header, without names. */
export const addresses = (value: string): string[] =>
  value.replace(/"(?:[^"\\]|\\.)*"/g, '').split(',').map((x) => (x.match(/<([^<>]+)>/)?.[1] ?? x).trim()).filter((x) => x.includes('@'));

/** As the connector names an attachment; an invitation in the letter itself, without a file, only when no file has it. */
function attachmentsOf(m: Message): { id: string; filename: string; mimeType: string }[] {
  const all = parts(m.payload);
  const files = all.filter((p) => p.filename).map((p) => ({ id: p.body?.attachmentId ?? `part:${p.partId}`, filename: p.filename!, mimeType: p.mimeType ?? '' }));
  if (files.some((f) => /^text\/calendar/i.test(f.mimeType) || /\.ics$/i.test(f.filename))) return files;
  const inline = all.find((p) => !p.filename && p.mimeType === 'text/calendar');
  return inline ? [...files, { id: inline.body?.attachmentId ?? `part:${inline.partId}`, filename: 'invite.ics', mimeType: 'text/calendar' }] : files;
}

const linkTo = (id: string) => gmailUrl(mailboxAddress(), `all/${id}`);

/** A letter as the connector gives it (`whole`: its text and attachments too, else its beginning). */
const letterOf = (m: Message, whole: boolean) => ({
  id: m.id, threadId: m.threadId, viewUrl: linkTo(m.threadId), labelIds: m.labelIds ?? [], snippet: m.snippet ?? '',
  sender: addresses(header(m.payload, 'From'))[0] ?? header(m.payload, 'From'), subject: header(m.payload, 'Subject'),
  toRecipients: addresses(header(m.payload, 'To')), ccRecipients: addresses(header(m.payload, 'Cc')),
  // When it reached the mailbox: the sender's own clock (Date) may be wrong.
  ...(m.internalDate && { date: new Date(Number(m.internalDate)).toISOString() }),
  ...(whole && { plaintextBody: bodyOf(m), attachments: attachmentsOf(m) }),
});

/** Letters in the trash and in spam (the user's decision, 2026-12-30) and drafts are not there, as with the connector: a draft is no letter, and must mark nothing. */
const alive = (t: { messages?: Message[] }): Message[] => (t.messages ?? []).filter((m) => !m.labelIds?.some((l) => ['TRASH', 'SPAM', 'DRAFT'].includes(l)));
const METADATA = `format=metadata&${['From', 'To', 'Cc', 'Subject'].map((h) => `metadataHeaders=${h}`).join('&')}`;

async function search({ query, pageSize }: Input) {
  const params = new URLSearchParams({ q: `-in:drafts ${query}`, maxResults: String(pageSize ?? 50) }); // without spam and the trash by itself
  const found = ((await call(`/threads?${params}`)).threads ?? []) as { id: string }[];
  const threads = await inTurn(found, AT_ONCE, async ({ id }) => {
    const messages = alive(await call(`/threads/${id}?${METADATA}`));
    return { id, viewUrl: linkTo(id), messageCount: messages.length, messages: messages.slice(-IN_LIST).map((m) => letterOf(m, false)) };
  });
  return { threads: threads.filter((t) => t.messageCount) };
}

async function attachment({ messageId, attachmentId }: Input): Promise<string> {
  const id = String(attachmentId);
  if (!id.startsWith('part:')) return decode((await call(`/messages/${messageId}/attachments/${encodeURIComponent(id)}`)).data ?? '');
  const part = parts((await call(`/messages/${messageId}?format=full`)).payload).find((p) => `part:${p.partId}` === id);
  return decode(part?.body?.data ?? '', header(part, 'Content-Type'));
}

// ---- Writing a letter

const line = (s: string) => s.replace(/[\r\n]+/g, ' ').trim();
const lines76 = (b: Buffer | string) => (Buffer.from(b as string).toString('base64').match(/.{1,76}/g) ?? []).join('\r\n');
/** A header's words outside ASCII (RFC 2047), in pieces of whole characters. */
export const encoded = (s: string): string => {
  const t = line(s);
  if (/^[\x20-\x7e]*$/.test(t)) return t;
  return (t.match(/.{1,10}/gu) ?? []).map((x) => `=?UTF-8?B?${Buffer.from(x).toString('base64')}?=`).join('\r\n ');
};
const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** The file a call's reference names (mail-draft.ts), as it was when the reference was made. */
function fileOf(reference: string): Buffer {
  const [, sha, file] = reference.match(/^sha256:([0-9a-f]{64}):(.+)$/s) ?? [];
  const bytes = file ? fs.readFileSync(file) : null;
  if (!bytes || crypto.createHash('sha256').update(bytes).digest('hex') !== sha) throw new Error(tr('файл вложения изменился', 'the attached file has changed'));
  return bytes;
}

/** The letter as Gmail takes it (RFC 822): the text, plain and HTML, the user's signature, the letter answered quoted under it, the files. */
export function mimeOf(input: Input, { from = '', signature = '', answered }: { from?: string; signature?: string; answered?: Message } = {}): string {
  let plain = String(input.body ?? '');
  let html = String(input.htmlBody ?? escape(plain).replace(/\n/g, '<br>'));
  if (signature) {
    plain += `\n\n-- \n${htmlText(signature)}`;
    html += `<br><br><div class="gmail_signature">${signature}</div>`;
  }
  const refs: string[] = [];
  if (answered) {
    // As Gmail writes it: `correspondence` cuts the quoted letter by these words.
    const d = new Date(Number(answered.internalDate));
    const on = `On ${d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })} at ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })} ${line(header(answered.payload, 'From'))} wrote:`;
    const text = bodyOf(answered);
    plain += `\n\n${on}\n${text.split('\n').map((l) => `> ${l}`).join('\n')}`;
    html += `<br><br><div class="gmail_quote"><div>${escape(on)}</div><blockquote style="margin:0 0 0 .8ex;border-left:1px solid #ccc;padding-left:1ex">${escape(text).replace(/\n/g, '<br>')}</blockquote></div>`;
    const id = line(header(answered.payload, 'Message-ID'));
    if (id) refs.push(`In-Reply-To: ${id}`, `References: ${line(`${header(answered.payload, 'References')} ${id}`).split(/\s+/).join('\r\n ')}`);
  }
  const text = (type: string, body: string) => [`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', lines76(body)].join('\r\n');
  const multipart = (type: string, list: string[]) => {
    const b = `jp_${crypto.randomBytes(12).toString('hex')}`;
    return [`Content-Type: multipart/${type}; boundary="${b}"`, '', ...list.flatMap((p) => [`--${b}`, p]), `--${b}--`].join('\r\n');
  };
  const files = ((input.attachments ?? []) as Record<string, string>[]).map((a) => {
    const name = line(a.filename!);
    const star = encodeURIComponent(name).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
    return [`Content-Type: ${a.mimeType}`, `Content-Disposition: attachment; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${star}`, 'Content-Transfer-Encoding: base64', '', lines76(fileOf(a.content!))].join('\r\n');
  });
  const body = multipart('alternative', [text('text/plain', plain), text('text/html', html)]);
  return [
    ...(from ? [`From: ${from}`] : []), `To: ${(input.to as string[]).map(line).join(', ')}`, `Subject: ${encoded(String(input.subject ?? ''))}`, ...refs, 'MIME-Version: 1.0',
    files.length ? multipart('mixed', [body, ...files]) : body,
  ].join('\r\n');
}

async function write(input: Input, send: boolean) {
  const own = (((await call('/settings/sendAs')).sendAs ?? []) as { sendAsEmail: string; displayName?: string; signature?: string; isDefault?: boolean }[]).find((s) => s.isDefault);
  const answered = input.replyToMessageId ? await withTexts(await call(`/messages/${input.replyToMessageId}?format=full`)) : undefined;
  const from = own ? (own.displayName ? `${/^[\x20-\x7e]*$/.test(own.displayName) ? `"${own.displayName.replace(/["\\]/g, '')}"` : encoded(own.displayName)} <${own.sendAsEmail}>` : own.sendAsEmail) : '';
  const raw = Buffer.from(mimeOf(input, { from, signature: input.includeSignature ? own?.signature : '', answered })).toString('base64url');
  const message = { raw, ...(answered && { threadId: answered.threadId }) };
  if (send) {
    const sent = await call('/messages/send', message, true);
    return { id: sent.id, viewUrl: linkTo(sent.threadId) };
  }
  const draft = await call('/drafts', { message }, true);
  return { id: draft.id, viewUrl: gmailUrl(mailboxAddress(), `drafts/${draft.message?.id ?? ''}`) };
}

// ---- The calls

const labelled = (l: { id: string; name: string }) => ({ labelId: l.id, name: l.name });

const TOOLS: Record<GmailTool, (i: Input) => Promise<unknown>> = {
  search_threads: search,
  get_thread: async ({ threadId }) => ({ messages: (await inTurn(alive(await call(`/threads/${threadId}?format=full`)), 1, withTexts)).map((m) => letterOf(m, true)) }),
  download_gmail_attachment: attachment,
  list_labels: async () => ({ labels: ((await call('/labels')).labels ?? []).map(labelled) }),
  create_label: async ({ displayName }) => labelled(await call('/labels', { name: displayName }, true)),
  label_message: ({ messageId, labelIds }) => call(`/messages/${messageId}/modify`, { addLabelIds: labelIds }),
  trash_message: ({ messageId }) => call(`/messages/${messageId}/trash`, {}),
  create_draft: (i) => write(i, false),
  send_message: (i) => write(i, true),
};

/** Up to `width` at a time, the results in the order of the list. */
async function inTurn<T, R>(list: T[], width: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(width, list.length) }, async () => {
    while (next < list.length) {
      const i = next++;
      out[i] = await f(list[i]!);
    }
  }));
  return out;
}

export const gmailApi: Gmail = (name, inputs) =>
  timed(`Gmail API ${name}`, async () => {
    await accessToken(); // not connected: said once, for the whole run
    // A search asks for its threads several at a time by itself.
    const results = await inTurn(inputs, name === 'search_threads' ? 1 : AT_ONCE, async (i): Promise<Returned> => {
      try {
        return { data: await TOOLS[name](i) };
      } catch (e) {
        return { error: messageOf(e), ...(e instanceof Lost && { lost: true as const }) };
      }
    });
    return { results, costUsd: 0 };
  });
