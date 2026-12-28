import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it, vi } from 'vitest';
import type { PostProcessed, VacancyContact } from '../../shared/analysis.ts';
import { type Application, readApplication, vacancyText, writeApplication } from './applications.ts';
import { readAudit } from './audit.ts';
import { changeState, readState } from './mail-state.ts';
import type { Gmail } from './gmail.ts';
import { correspondence, draftLetter, emailContacts, makeDraft, replyLetter } from './mail-draft.ts';
import { vacancyLink } from './telegram-send.ts';
import { putText } from './test-texts.ts';

// The published rule, not the user's own rules/email-message.local.json.
vi.mock('./config.ts', async (real) => ({ ...(await real<typeof import('./config.ts')>()), ruleFile: (name: string) => path.join(import.meta.dirname, '../../rules', name) }));

let root: string;
let folder: string;
const email = (value: string, purpose: VacancyContact['purpose'] = 'apply'): VacancyContact => ({ kind: 'email', value, purpose, quote: `mail ${value}` });
const processed = (contacts: VacancyContact[], language = 'ru'): PostProcessed =>
  ({ result: { vacancy: { title: 'Project Manager (Fintech)', company: 'Acme', location: '', language }, contacts }, template: 'standard', warnings: [] }) as unknown as PostProcessed;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'draft-'));
  folder = path.join(root, 'Acme (PM) 2026-12-02 1000');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'CV.docx'), 'cv');
  const app = { createdAt: '', company: 'Acme', title: 'PM', position: 'PM', urls: ['https://acme.com/jobs/1'], sessionIds: ['s1'], cvFile: 'CV.docx', status: 'ready', readyAt: '2026-12-02T10:00:00Z' };
  writeApplication(folder, app as unknown as Application);
  putText(folder, '# PM\n\nSend your CV to jobs@acme.com. Press: press@acme.com. Not: anna.jobs@acme.com.ua\n');
});

function fake(answer: { data: unknown } | { error: string } = { data: { id: 'r-1', viewUrl: 'https://mail.google.com/d/r-1' } }) {
  const calls: { tool: string; inputs: any[] }[] = [];
  const gmail: Gmail = async (tool, inputs) => {
    calls.push({ tool, inputs });
    return { results: [answer], costUsd: 0 };
  };
  return { gmail, calls };
}

it('lists only the addresses to apply to written whole in the vacancy text, each once', () => {
  const p = processed([email('jobs@acme.com'), email('mailto:JOBS@acme.com'), email('press@acme.com', 'other'), email('made@up.com'), email('jobs@acme.co'), email('not an address')]);
  expect(emailContacts(p, vacancyText(folder)!)).toEqual([
    { address: 'jobs@acme.com', quote: 'mail jobs@acme.com' },
  ]);
});

it('takes an address written against robots, only when the text has it', () => {
  const text = 'Reply with your resume (PDF or Word) to jobs.2026 (at) jollytech.com with subject “X”, or cv[at]acme[dot]com. Work at acme.com.';
  const found = (v: string) => emailContacts(processed([email(v)]), text).map((c) => c.address);
  expect(found('jobs.2026 (at) jollytech.com')).toEqual(['jobs.2026@jollytech.com']);
  expect(found('jobs.2026@jollytech.com')).toEqual(['jobs.2026@jollytech.com']);
  expect(found('cv[at]acme[dot]com')).toEqual(['cv@acme.com']);
  expect(found('work@acme.com')).toEqual([]);
  expect(found('2026 (at) jollytech.com')).toEqual([]);
});

it('writes the letter in the vacancy’s language, the title a link in the HTML', () => {
  const l = draftLetter(processed([], 'ru'), 'https://acme.com/jobs/1?a=1&b=2', '', []);
  expect(l.subject).toBe('Отклик на вакансию Project Manager (Fintech)');
  expect(l.body).toContain('ищете Project Manager (Fintech) (https://acme.com/jobs/1?a=1&b=2).');
  expect(l.htmlBody).toContain('<a href="https://acme.com/jobs/1?a=1&amp;b=2">Project Manager (Fintech)</a>');
  expect(draftLetter(processed([], 'de'), '', '', []).subject).toBe('Application: Project Manager (Fintech)');
});

it('has the subject the vacancy asks for, of the addresses offered, when it is one', () => {
  const p = processed([{ ...email('pt@acme.com'), subject: ' PT-101\n' }, { ...email('es@acme.com'), subject: 'ES-202' }, email('hr@acme.com'), { ...email('press@acme.com', 'other'), subject: 'Press' }], 'en');
  const subject = (removed: string[]) => draftLetter(p, '', '', emailContacts(p, 'pt@acme.com es@acme.com hr@acme.com press@acme.com', [], removed)).subject;
  expect(subject(['es@acme.com'])).toBe('PT-101');
  expect(subject(['pt@acme.com'])).toBe('ES-202');
  expect(subject([])).toBe('Application: Project Manager (Fintech)');
  expect(subject(['pt@acme.com', 'es@acme.com'])).toBe('Application: Project Manager (Fintech)');
});

it('makes one draft with the resume by reference, records it and audits it; a draft is not sent', async () => {
  const { gmail, calls } = fake();
  const p = processed([email('jobs@acme.com'), email('press@acme.com')]);
  const d = await makeDraft({ folder, app: readApplication(folder)! }, p, ['Jobs@acme.com', 'press@acme.com'], gmail, { now: () => new Date('2026-12-02T11:00:00Z') });
  expect(calls.map((c) => c.tool)).toEqual(['create_draft']);
  const input = calls[0].inputs[0];
  expect(input).toMatchObject({ to: ['jobs@acme.com', 'press@acme.com'], includeSignature: true, attachments: [{ filename: 'CV.docx' }] });
  // A copy in claude -p's own folder (it attaches only what it may read), named as the resume, removed after the call.
  expect(input.attachments[0].content).toMatch(/^sha256:[0-9a-f]{64}:.*jobpanic-claude\/attach\/[0-9a-f]{64}\/CV\.docx$/);
  expect(d).toEqual({ to: ['jobs@acme.com', 'press@acme.com'], draftId: 'r-1', link: 'https://acme.com/jobs/1', url: 'https://mail.google.com/d/r-1', at: '2026-12-02T11:00:00.000Z' });
  expect(readApplication(folder)!.emailDrafts).toEqual([d]);
  expect(readApplication(folder)!.status).toBe('ready');
  expect(readAudit()).toMatchObject([{ channel: 'gmail', action: 'draft', ok: true, to: 'jobs@acme.com, press@acme.com', url: d.url, file: 'CV.docx' }]);
});

it('refuses and audits a letter to an address the analysis gave for something else', async () => {
  const { gmail, calls } = fake();
  await expect(makeDraft({ folder, app: readApplication(folder)! }, processed([email('jobs@acme.com'), email('press@acme.com', 'other')]), ['press@acme.com'], gmail)).rejects.toThrow(/press@acme.com/);
  expect(calls).toHaveLength(0);
  expect(readAudit()).toMatchObject([{ channel: 'gmail', action: 'draft', ok: false, to: 'press@acme.com' }]);
});

it('sends the letter itself when asked: send_message, audited as a send, kept as sent; the copy of the resume is removed', async () => {
  const { gmail, calls } = fake();
  const d = await makeDraft({ folder, app: readApplication(folder)! }, processed([email('jobs@acme.com')]), ['jobs@acme.com'], gmail, { now: () => new Date('2026-12-02T11:00:00Z'), send: true });
  expect(calls.map((c) => c.tool)).toEqual(['send_message']);
  expect(d).toMatchObject({ to: ['jobs@acme.com'], sent: true });
  expect(fs.existsSync(String(calls[0].inputs[0].attachments[0].content).split(':').slice(2).join(':'))).toBe(false);
  expect(readAudit()).toMatchObject([{ channel: 'gmail', action: 'send', ok: true, to: 'jobs@acme.com', file: 'CV.docx' }]);
  // Never twice to one address, nor a draft to it: refused and journaled.
  await expect(makeDraft({ folder, app: readApplication(folder)! }, processed([email('jobs@acme.com')]), ['JOBS@acme.com'], gmail, { send: true })).rejects.toThrow(/уже отправлено/);
  await expect(makeDraft({ folder, app: readApplication(folder)! }, processed([email('jobs@acme.com')]), ['jobs@acme.com'], gmail)).rejects.toThrow(/уже отправлено/);
  expect(calls).toHaveLength(1);
  expect(readAudit().slice(1)).toMatchObject([{ action: 'send', ok: false }, { action: 'draft', ok: false }]);
});

it('takes the only draft call of its run as the draft, whatever the model retyped, with the recipients it used', async () => {
  const gmail: Gmail = async (_tool, inputs) => ({ results: [{ error: 'the call was not made' }], costUsd: 0, unasked: [{ input: { ...inputs[0], subject: 'retyped', cc: ['boss@acme.com'] }, result: { data: { id: 'r-2', viewUrl: 'u' } } }] });
  const d = await makeDraft({ folder, app: readApplication(folder)! }, processed([email('jobs@acme.com')]), ['jobs@acme.com'], gmail);
  expect(d).toMatchObject({ draftId: 'r-2', to: ['jobs@acme.com', 'boss@acme.com'] });
  expect(readAudit()).toMatchObject([{ action: 'draft', ok: true, to: 'jobs@acme.com, boss@acme.com' }]);
});

it('refuses addresses not in the text, an application not accepted, and audits Gmail’s failure', async () => {
  const { gmail, calls } = fake();
  const p = processed([email('jobs@acme.com')]);
  await expect(makeDraft({ folder, app: readApplication(folder)! }, p, ['made@up.com'], gmail)).rejects.toThrow(/made@up.com/);
  writeApplication(folder, { ...readApplication(folder)!, readyAt: undefined, status: 'prepared' } as Application);
  await expect(makeDraft({ folder, app: readApplication(folder)! }, p, ['jobs@acme.com'], gmail)).rejects.toThrow(/Принять все правки/);
  expect(calls).toEqual([]);
  writeApplication(folder, { ...readApplication(folder)!, readyAt: '2026-12-02T10:00:00Z', status: 'ready' } as Application);
  await expect(makeDraft({ folder, app: readApplication(folder)! }, p, ['jobs@acme.com'], fake({ error: 'quota' }).gmail)).rejects.toThrow('quota');
  expect(readApplication(folder)!.emailDrafts).toBeUndefined();
  expect(readAudit().map((e) => [e.action, e.ok, e.error])).toEqual([
    ['draft', false, expect.stringMatching(/made@up.com/)],
    ['draft', false, expect.stringMatching(/Принять все правки/)],
    ['draft', false, 'quota'],
  ]);
});

it('answers a letter offering the job in its thread: yes, the short answers, the resume', async () => {
  const threadId = '1a2510457c2aee30';
  const url = `https://mail.google.com/mail/?authuser=me%40gmail.com#all/${threadId}`;
  changeState((s) => void (s.offers = [{ threadId, messageId: 'm2', url, at: '', from: 'jobs@acme.com', subject: 'PM – 6 months', text: '' }]));
  writeApplication(folder, { ...readApplication(folder)!, urls: [url] });
  const p = processed([email('jobs@acme.com')], 'en');
  p.result.reply = 'Available from January.\nRate: 600 EUR a day.';
  const offer = readState().offers![0]!;
  const { gmail, calls } = fake();
  // A folder listing the thread (Дубль, join) is no reply by itself: only the analysis made from the letter passes it.
  await makeDraft({ folder, app: readApplication(folder)! }, p, ['jobs@acme.com'], gmail);
  expect(calls[0]!.inputs[0].replyToMessageId).toBeUndefined();
  expect(calls[0]!.inputs[0].body).not.toContain('mail.google.com'); // never the user's mailbox as the vacancy's link
  await makeDraft({ folder, app: readApplication(folder)! }, p, ['jobs@acme.com'], gmail, { offer });
  const input = calls[1]!.inputs[0];
  expect(input.replyToMessageId).toBe('m2');
  expect(input.subject).toBe('Re: PM – 6 months');
  expect(input.body).toBe('Hello,\n\nYes, I am interested in the position: PM.\n\nAvailable from January.\nRate: 600 EUR a day.\n\nPlease find my resume attached.');
  // Without questions: no empty lines in the middle; a vacancy of a page is answered as before.
  p.result.reply = '';
  // The user's own address, quoted in a recruiter's letter, is never a recipient.
  putText(folder, `${vacancyText(folder)}\nOn Monday me@gmail.com wrote:\n`);
  await expect(makeDraft({ folder, app: readApplication(folder)! }, processed([email('jobs@acme.com'), email('me@gmail.com')], 'en'), ['me@gmail.com'], gmail, { offer })).rejects.toThrow(/me@gmail\.com/);
  expect(replyLetter(p, offer, '', '').body).toBe('Hello,\n\nYes, I am interested in the position: Project Manager (Fintech).\n\nPlease find my resume attached.');
  expect(draftLetter(p, '', 'PM', []).subject).toMatch(/^Application/);
});

it('gives the letters there are with the addresses, and says that the letter offering the job was answered', async () => {
  const offer = { threadId: 't2', messageId: 'm3', url: '', at: '2026-12-21T12:00:00.000Z', from: 'a@red.com', subject: 'PM', text: '' };
  const letter = (id: string, date: string, sent: boolean, snippet: string) => ({ id, date, subject: 'PM', sender: sent ? 'me@gmail.com' : 'a@red.com', snippet, viewUrl: `u-${id}`, labelIds: sent ? ['SENT'] : [] });
  const { gmail, calls } = fake({ data: { threads: [
    { id: 't2', viewUrl: 'u2', messages: [letter('m4', '2026-12-22T08:00:00Z', true, 'My CV. On Mon, Dec 21, 2026 at 2:45 PM A &lt;a@red.com&gt; wrote: Hi'), letter('m3', '2026-12-21T12:00:00Z', false, 'I&#39;m hiring')] },
    { id: 't1', viewUrl: 'u1', messageCount: 9, messages: [letter('m1', '2026-04-10T12:00:00Z', false, 'Hi')] },
  ] } });
  const threads = await correspondence(['a@red.com'], gmail, offer);
  expect(calls).toEqual([{ tool: 'search_threads', inputs: [{ query: '{from:a@red.com to:a@red.com}', pageSize: 10 }] }]);
  expect(threads.map((t) => [t.id, t.answeredAt, t.letters.map((l) => [l.out, l.text])])).toEqual([
    ['t2', '2026-12-22T08:00:00.000Z', [[false, "I'm hiring"], [true, 'My CV.']]],
    ['t1', undefined, [[false, 'Hi']]],
  ]);
  expect(threads.map((t) => [t.offer, t.more])).toEqual([[true, undefined], [undefined, true]]);
  // Offered again in a thread answered before: not this letter.
  expect((await correspondence(['a@red.com'], gmail, { ...offer, at: '2026-12-24T12:00:00.000Z' }))[0]!.answeredAt).toBeUndefined();
  expect(await correspondence(['a@red.com'], fake({ data: {} }).gmail)).toEqual([]);
  await expect(correspondence(['a@red.com'], fake({ error: 'quota' }).gmail)).rejects.toThrow('quota');
});

it('names the position in the reply, a link when the vacancy has one', () => {
  const offer = { threadId: 't', messageId: 'm', url: '', at: '', from: '', subject: 'PM', text: '' };
  const l = replyLetter(processed([], 'en'), offer, '', 'https://acme.com/1');
  expect(replyLetter(processed([], 'en'), offer, 'Program Director', '').body).toContain('position: Program Director.'); // corrected by the user
  expect(l.body).toContain('Project Manager (Fintech) (https://acme.com/1)');
  expect(l.htmlBody).toContain('<a href="https://acme.com/1">Project Manager (Fintech)</a>');
});

it('gives the vacancy’s link in the company’s own system, whichever is the main one', () => {
  const link = (main: string, ...urls: string[]) => vacancyLink({ mainUrl: { url: main, why: 'first' }, urls });
  const hirify = 'https://hirify.me/jobs/1-pm';
  expect(link(hirify, hirify, 'https://acme.com/jobs/pm-1')).toBe('https://acme.com/jobs/pm-1');
  expect(link(hirify, hirify)).toBe(hirify);
  expect(link('https://www.itjobs.pt/oferta/1/pm', 'https://acme.com/jobs/pm-1')).toBe('https://acme.com/jobs/pm-1');
  expect(link('https://docs.google.com/forms/d/x/viewform?authuser=me%40gmail.com&a=1')).toBe('https://docs.google.com/forms/d/x/viewform?a=1');
  expect(link('https://acme.com/jobs/pm-1?utm_source=x&utm_medium=y')).toBe('https://acme.com/jobs/pm-1');
  expect(link('https://www.linkedin.com/jobs/view/4111111111/?midToken=a&trkEmail=b&otpToken=c&trk=d')).toBe('https://www.linkedin.com/jobs/view/4111111111/');
  expect(link('https://landing.jobs/at/x/pm-1', 'https://landing.ai/careers/project-manager')).toBe('https://landing.ai/careers/project-manager');
  expect(link('https://www.linkedin.com/jobs/search/?currentJobId=4111111111&eid=x')).toBe('https://www.linkedin.com/jobs/view/4111111111');
  expect(link('https://www.linkedin.com/jobs/view/4111111111/?currentJobId=4222222222')).toBe('https://www.linkedin.com/jobs/view/4111111111/');
  expect(link('https://acme.com/careers/apply?refId=4521&utm_source=x')).toBe('https://acme.com/careers/apply?refId=4521');
  const gmail = 'https://mail.google.com/mail/?authuser=me%40gmail.com#all/1a2510457c2aee30';
  expect(link(gmail, gmail)).toBe('');
  expect(link('https://www.linkedin.com/feed/')).toBe('');
  expect(link('https://www.linkedin.com/feed/', 'https://acme.com/jobs/pm-1')).toBe('https://acme.com/jobs/pm-1');
  expect(link(gmail, gmail, 'https://acme.com/jobs/pm-1')).toBe('https://acme.com/jobs/pm-1');
});

it('a letter that may have gone is told and journaled, before a call Gmail refused', async () => {
  const lost = { error: 'no answer', lost: true as const };
  const gmail: Gmail = async (_tool, inputs) => ({ results: [lost], costUsd: 0, unasked: [{ input: { ...inputs[0], body: 'retyped' }, result: { error: 'refused' } }] });
  const ref = { folder, app: readApplication(folder)! };
  await expect(makeDraft(ref, processed([email('jobs@acme.com')]), ['jobs@acme.com'], gmail, { send: true })).rejects.toThrow('no answer');
  expect(readAudit().map((e) => e.error).sort()).toEqual(['no answer', 'refused']);
});
