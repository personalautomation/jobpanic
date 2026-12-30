import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { addresses, encoded, gmailApi, htmlText, mimeOf } from './gmail-api.ts';
import { gmail, gmailOf } from './gmail.ts';
import { readThread } from './mail-read.ts';

const token = vi.hoisted(() => ({ now: 'old' }));
vi.mock('./gmail-auth.ts', () => ({ accessToken: async (anew?: boolean) => (anew ? (token.now = 'new') : token.now), mailboxAddress: () => 'me@gmail.com' }));

const b64 = (s: string) => Buffer.from(s).toString('base64url');
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const asked: { url: string; method?: string; body: any; token: string }[] = [];
let answer: (url: string, n: number) => Response;

beforeEach(() => {
  asked.length = 0;
  token.now = 'old';
  vi.stubGlobal('fetch', async (url: string, o: any) => {
    asked.push({ url: url.replace(/^.*\/users\/me/, ''), method: o.method, body: o.body && JSON.parse(o.body), token: o.headers.authorization });
    return answer(asked.at(-1)!.url, asked.length);
  });
});
afterEach(() => vi.unstubAllGlobals());

const h = (o: Record<string, string>) => Object.entries(o).map(([name, value]) => ({ name, value }));
const letter = (id: string, more: object = {}) => ({
  id, threadId: 't', labelIds: ['INBOX'], snippet: 'Hi', internalDate: '1798797600000',
  payload: { mimeType: 'multipart/mixed', headers: h({ From: '"Doe, Jane" <jane@acme.com>', To: 'Me <me@gmail.com>, x@y.z', Subject: 'PM' }), parts: [
    { partId: '0', mimeType: 'text/plain', body: { data: b64('Привет') } },
    { partId: '1', mimeType: 'text/calendar', filename: 'invite.ics', body: { attachmentId: 'A1' } },
  ] },
  ...more,
});

it('is taken with the provider api, the connector with the subscription', () => {
  expect(gmailOf('api')).toBe(gmailApi);
  expect(gmailOf('subscription')).toBe(gmail);
  expect(gmailOf()).toBe(gmail);
});

it('reads a thread as the check needs it, without its letters in the trash or spam and its drafts', async () => {
  answer = () => json({ messages: [letter('a'), letter('b', { labelIds: ['TRASH'] }), letter('c', { labelIds: ['DRAFT'] }), letter('d', { labelIds: ['SPAM'] })] });
  const { results, costUsd } = await gmailApi('get_thread', [{ threadId: 't' }]);
  expect(costUsd).toBe(0);
  expect(readThread((results[0] as any).data)).toEqual([{
    id: 'a', threadId: 't', url: 'https://mail.google.com/mail/?authuser=me%40gmail.com#all/t', date: new Date(1798797600000).toISOString(),
    from: 'jane@acme.com', to: ['me@gmail.com', 'x@y.z'], subject: 'PM', text: 'Привет', attachments: ['invite.ics'], sent: false,
    invites: [{ id: 'A1', filename: 'invite.ics', mimeType: 'text/calendar' }],
  }]);
});

it('reads a long text that comes apart from its letter', async () => {
  answer = (url) => (url.includes('/attachments/') ? json({ data: b64('Long') }) : json({ messages: [letter('a', { payload: { mimeType: 'text/plain', body: { attachmentId: 'T1' } } })] }));
  expect((await gmailApi('get_thread', [{ threadId: 't' }])).results).toMatchObject([{ data: { messages: [{ plaintextBody: 'Long' }] } }]);
});

it('waits out Gmail’s limit of a minute', async () => {
  vi.useFakeTimers();
  answer = (_, n) => (n <= 7 ? json({ error: { message: 'User Rate Limit Exceeded', errors: [{ reason: 'userRateLimitExceeded' }] } }, 403) : json({ labels: [] }));
  const run = gmailApi('list_labels', [{}]);
  await vi.runAllTimersAsync();
  vi.useRealTimers();
  expect((await run).results).toEqual([{ data: { labels: [] } }]);
});

it('gives a search the newest letters of each thread and their number', async () => {
  answer = (url) => (url.startsWith('/threads?') ? json({ threads: [{ id: 't' }] }) : json({ messages: ['1', '2', '3', '4', '5', '6'].map((i) => letter(i)) }));
  const { results } = await gmailApi('search_threads', [{ query: 'after:2026/12/01', pageSize: 50 }]);
  const [t] = (results[0] as any).data.threads;
  expect([t.id, t.messageCount, t.messages.map((m: any) => m.id)]).toEqual(['t', 6, ['2', '3', '4', '5', '6']]);
  expect(new URLSearchParams(asked[0]!.url.split('?')[1]).get('q')).toBe('-in:drafts after:2026/12/01');
});

it('keeps the results in order, a refused one an error of its own', async () => {
  answer = (url) => (url.includes('/B/') ? json({ error: { message: 'Not found' } }, 404) : json({ id: 'x' }));
  const { results, unasked } = await gmailApi('trash_message', [{ messageId: 'A' }, { messageId: 'B' }, { messageId: 'C' }]);
  expect(results).toEqual([{ data: { id: 'x' } }, { error: 'Gmail 404: Not found' }, { data: { id: 'x' } }]);
  expect(unasked).toBeUndefined();
});

it('renews the access once when Gmail refuses it', async () => {
  answer = (_, n) => (n === 1 ? json({}, 401) : json({ labels: [{ id: 'L', name: 'Work' }] }));
  expect((await gmailApi('list_labels', [{}])).results).toEqual([{ data: { labels: [{ labelId: 'L', name: 'Work' }] } }]);
  expect(asked.map((a) => a.token)).toEqual(['Bearer old', 'Bearer new']);
});

const outgoing = { to: ['hr@acme.com'], subject: 'Отклик: PM', body: 'Hello', htmlBody: '<b>Hello</b>', includeSignature: true };
const sends = () => asked.filter((a) => a.url === '/messages/send').length;

it('never sends a letter twice: one without an answer is lost, one refused an error', async () => {
  const sendAs = json({ sendAs: [] });
  answer = (url) => { if (url === '/messages/send') throw new TypeError('fetch failed'); return sendAs.clone(); };
  expect((await gmailApi('send_message', [outgoing])).results).toMatchObject([{ lost: true }]);
  expect(sends()).toBe(1);
  answer = (url) => (url === '/messages/send' ? json({}, 503) : sendAs.clone());
  expect((await gmailApi('send_message', [outgoing])).results).toMatchObject([{ lost: true }]);
  expect(sends()).toBe(2);
  answer = (url) => (url === '/messages/send' ? json({ error: { message: 'bad' } }, 400) : sendAs.clone());
  expect((await gmailApi('send_message', [outgoing])).results).toEqual([{ error: 'Gmail 400: bad' }]);
});

it('answers a letter in its thread, with the signature and the resume', async () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'jp-gmail-')), 'CV.docx');
  fs.writeFileSync(file, 'resume');
  const sha = crypto.createHash('sha256').update('resume').digest('hex');
  const offer = letter('a');
  offer.payload.headers.push(...h({ 'Message-ID': '<1@acme>', References: '<0@acme>' }));
  answer = (url) => (url.includes('sendAs') ? json({ sendAs: [{ sendAsEmail: 'me@gmail.com', displayName: 'Илья', signature: '<div>Ilia</div>', isDefault: true }] }) : url === '/drafts' ? json({ id: 'r1', message: { id: 'm1', threadId: 't' } }) : json(offer));
  const input = { ...outgoing, replyToMessageId: 'a', attachments: [{ content: `sha256:${sha}:${file}`, filename: 'CV.docx', mimeType: 'application/x' }] };
  const { results } = await gmailApi('create_draft', [input]);
  fs.rmSync(path.dirname(file), { recursive: true });
  expect(results).toEqual([{ data: { id: 'r1', viewUrl: 'https://mail.google.com/mail/?authuser=me%40gmail.com#drafts/m1' } }]);
  const { message } = asked.at(-1)!.body;
  expect(message.threadId).toBe('t');
  const raw = Buffer.from(message.raw, 'base64url').toString();
  expect(raw).toContain('To: hr@acme.com\r\n');
  expect(raw).toContain('In-Reply-To: <1@acme>\r\nReferences: <0@acme>\r\n <1@acme>\r\n');
  expect(raw).toContain(Buffer.from('resume').toString('base64'));
  const plain = Buffer.from(raw.match(/text\/plain.*?\r\n\r\n(.*?)\r\n--/s)![1]!, 'base64').toString();
  expect(plain).toMatch(/^Hello\n\n-- \nIlia\n\nOn \w{3}, .*\d{4} at .* wrote:\n> Привет$/);
});

it('refuses an attachment changed since', () => {
  expect(() => mimeOf({ ...outgoing, attachments: [{ content: `sha256:${'0'.repeat(64)}:/etc/hostname`, filename: 'x', mimeType: 'x' }] })).toThrow('вложения');
});

it('lets no header be added through a subject', () => {
  expect(encoded('Hi\r\nBcc: evil@x.com')).toBe('Hi Bcc: evil@x.com');
  expect(encoded('Отклик').split('\r\n ').map((x) => Buffer.from(x.slice(10, -2), 'base64').toString()).join('')).toBe('Отклик');
});

it('reads an HTML letter with the addresses of its links', () => {
  expect(htmlText('<style>p{}</style><p>Your&nbsp;application</p><a class="b" href="https://hirify.me/applications/5">See&#33;</a>')).toBe('Your application\nSee! (https://hirify.me/applications/5)');
  expect(htmlText('<p>candidatura n&atilde;o &Aacute;rea Dep&oacute;sitos &ccedil; &foo;</p>')).toBe('candidatura não Área Depósitos ç &foo;');
  expect(addresses('"Doe, Jane" <jane@acme.com>, b@c.de')).toEqual(['jane@acme.com', 'b@c.de']);
});
