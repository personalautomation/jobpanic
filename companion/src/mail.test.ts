import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { type Application, readApplication, setMark, updateApplication, writeApplication } from './applications.ts';
import { type Gmail, readCalls, readSaved, unaskedLines } from './gmail.ts';
import { answerMail, checkMail, mailProgress } from './mail.ts';
import { type Judgement, type MailDeps, changeState, decideOffer, mailOffers, ownOf, readState, offerOf } from './mail-state.ts';
import { store } from './store.ts';
import { daySearches, inviteLine } from './mail-read.ts';
import { readLetter } from './mail-save.ts';
import { readAudit } from './audit.ts';
import { mailAudit } from './mail-audit.ts';
import { linkThread, searchMail, unlinkThread } from './mail-link.ts';
import { addressesIn } from '../../shared/mail-address.ts';
import { TELEGRAM_LETTER, letterFacts, trashWanted } from '../../shared/mail.ts';
import { putText } from './test-texts.ts';

let root: string;
/** Gmail: threads by id, each with its letters. */
let box: Record<string, { id: string; from: string; to?: string[]; subject: string; text: string; date?: string; sent?: boolean; ics?: string }[]>;
/** What the model says of a thread; without one it is not chosen to be read. */
let says: Record<string, { application?: string; sure?: boolean; letters: Partial<Judgement['letters'][number]>[] }>;
let calls: { tool: string; inputs: any[] }[];
let prompts: string[];
let trashFails: boolean;
let labelThere: boolean;
let labelFails: boolean;

const viewUrl = 'https://mail.google.com/mail/?authuser=me@gmail.com#all/x';
/** As in Gmail's list. */
const undotted = (a: string) => a.replace(/\.(?=.*@)/g, '');

const gmail: Gmail = async (tool, inputs) => {
  calls.push({ tool, inputs });
  return {
    costUsd: 0.01,
    results: inputs.map((i) => {
      if (tool === 'trash_message') return trashFails ? { error: 'denied' } : { data: {} };
      if (tool === 'list_labels') return { data: { labels: labelThere ? [{ labelId: 'Label_other', name: 'B Work/Old employer' }, { labelId: 'Label_work', name: 'B Work' }] : [] } };
      if (tool === 'create_label') return { data: { labelId: 'Label_new', name: i.displayName } };
      if (tool === 'label_message') return labelFails ? { error: 'denied' } : { data: {} };
      if (tool === 'get_thread')
        return { data: { messages: box[String(i.threadId)]!.map((l) => ({ id: l.id, threadId: i.threadId, sender: l.from, subject: l.subject, plaintextBody: l.text, date: l.date ?? '2026-12-01T10:00:00Z', labelIds: l.sent ? ['SENT'] : ['INBOX'], viewUrl, toRecipients: l.to ?? ['me@gmail.com'], ...(l.ics && { attachments: [{ filename: 'invite.ics', id: `att-${l.id}`, mimeType: 'text/calendar' }] }) })) } };
      if (tool === 'download_gmail_attachment') {
        // As claude -p gives it: the file saved among its tool results.
        const file = path.join(root, '.claude/projects/p/s/tool-results', `mcp-claude_ai_Gmail-blob-1-${i.messageId}.bin`);
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, Object.values(box).flat().find((l) => l.id === i.messageId)!.ics!);
        return readSaved({ data: `Downloaded from Gmail: "${i.filename}" (text/calendar, 1 bytes).[Resource from claude.ai Gmail at gmail-attachment://${i.messageId}/0] Binary content (text/calendar, 1KB) saved to ${file}` });
      }
      return { data: String(i.query).includes('before:') ? {} : { threads: Object.entries(box).map(([id, ls]) => ({ id, messages: ls.slice(-1).map((l) => ({ id: l.id, sender: undotted(l.from), subject: l.subject, toRecipients: (l.to ?? ['me@gmail.com']).map(undotted) })) })) } };
    }),
  };
};

let factPrompts: string[] = [];
let oldFacts: Record<number, object> = {};

const deps: MailDeps = {
  gmail,
  sessionsDir: '/none',
  now: () => new Date('2026-12-01T18:00:00Z'),
  ask: async (_system, user) => {
    // Letters saved before the model read whether they wait for the user (readOldFacts): its answer, else none of them does.
    if (user.startsWith('APPLICATION:')) {
      factPrompts.push(user);
      const n = user.split('--- LETTER ').length - 1;
      return { costUsd: 0.001, result: { letters: Array.from({ length: n }, (_, i) => ({ letter: i + 1, asks: false, meeting: '', deadline: false, held: false, cancelled: false, ...oldFacts[i] })) } as any };
    }
    prompts.push(user);
    if (!user.startsWith('APPLICATIONS')) {
      const lines = user.split('THREADS\n')[1]!.split('\n');
      return { costUsd: 0.01, result: { threads: lines.flatMap((l, i) => (Object.keys(says).some((id) => l.includes(box[id]!.at(-1)!.subject)) ? [i + 1] : [])) } as any };
    }
    const apps = user.split('\n\n')[0]!.split('\n').slice(1);
    const threads = user.split('=== THREAD ').slice(1).map((t, i) => {
      const id = Object.keys(says).find((k) => t.includes(`Subject: ${box[k]!.at(-1)!.subject}`))!;
      const { application, sure = true, letters } = says[id]!;
      return {
        thread: i + 1, sure, application: application ? apps.findIndex((a) => a.includes(application)) + 1 : 0,
        // As the model answers: whether it waits for the user and an interview's time too (`asks: undefined`: a letter judged before it did).
        letters: letters.map((l, n) => ({ letter: n + 1, kind: 'other', sure: true, quote: '', asks: false, meeting: '', deadline: false, held: false, cancelled: false, ...l })),
      };
    });
    return { costUsd: 0.01, result: { threads } as any };
  },
};

function application(company: string, title: string, text?: string): string {
  const folder = path.join(root, `${company} (${title})`);
  fs.mkdirSync(folder);
  const app: Application = { createdAt: '2026-11-30T10:00:00.000Z', company, title, position: title, urls: [], sessionIds: [`s-${company}-${title}`], cvFile: '', status: 'applied', appliedAt: '2026-11-30T11:00:00.000Z' };
  writeApplication(folder, app);
  if (text) putText(folder, `# ${title}\n\n## Описание\n\n${text}`);
  return folder;
}

const trashed = () => calls.filter((c) => c.tool === 'trash_message').flatMap((c) => c.inputs.map((i) => i.messageId));
const receipt = { from: 'no-reply@ats.rippling.com', subject: 'Thank you for applying to Perle', text: 'Thank you for applying to Perle! We have received your application.' };
const received = { kind: 'received' as const, quote: 'We have received your application' };

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'mail-'));
  box = {};
  says = {};
  calls = [];
  prompts = [];
  trashFails = false;
  labelThere = true;
  labelFails = false;
});

it('saves a receipt whole, and only then moves it to the trash', async () => {
  const folder = application('Perle', 'Operations Specialist');
  box.t1 = [{ id: 't1', ...receipt }];
  says.t1 = { application: 'Perle', letters: [received] };
  const r = await checkMail(root, deps);
  expect(r).toMatchObject({ questions: [], report: { found: 1, read: 1, trashed: 1, problems: [] } });
  expect(r.previous).toBeUndefined();
  // As it is after the trash.
  expect(r.report.linked).toMatchObject([{ company: 'Perle', marked: false, letter: { id: 't1', trash: '2026-12-01T18:00:00.000Z' } }]);
  expect(trashed()).toEqual(['t1']);
  const [ref] = readApplication(folder)!.mail!;
  expect(ref).toMatchObject({ id: 't1', kind: 'received', trash: '2026-12-01T18:00:00.000Z', url: viewUrl });
  expect(readLetter(ref!)!.text).toContain(receipt.text);
  expect(r.applications[0]!.app.mail).toEqual(readApplication(folder)!.mail);

  // Not listed as new, nor paid for, nor moved again.
  calls = [];
  prompts = [];
  // The report of the check that did something is still there.
  expect(await checkMail(root, deps)).toMatchObject({ report: { found: 0, read: 0, linked: [] }, previous: r.report });
  expect(prompts).toEqual([]);
  expect(trashed()).toEqual([]);
});

it('a yes about the kind of a letter keeps what the user corrected in it', async () => {
  const folder = application('Perle', 'Operations Specialist', 'Write to jobs@perle.com');
  box.t1 = [{ id: 't1', from: 'jobs@perle.com', subject: 'Your application', text: 'We would like a call on Dec 9.' }];
  says.t1 = { application: 'Perle', letters: [{ kind: 'interview', sure: false, quote: 'a call', asks: true, step: 'confirm', meeting: '2026-12-09' }] };
  const r = await checkMail(root, deps);
  expect(r.questions).toMatchObject([{ id: 't1', linked: true }]);
  updateApplication(folder, (a) => void Object.assign(a.mail![0]!, { asks: false, meeting: { at: '2026-12-10' } }));
  await answerMail(root, 't1', true, deps);
  expect(readApplication(folder)!.mail![0]).toMatchObject({ kind: 'interview', asks: false, meeting: { at: '2026-12-10' } });
});

it('keeps a receipt that asks for a step (a link, a questionnaire) out of the trash', async () => {
  const folder = application('Perle', 'Operations Specialist');
  box.t1 = [{ id: 't1', ...receipt, text: `${receipt.text} Please complete this short questionnaire: https://perle.com/survey` }];
  says.t1 = { application: 'Perle', letters: [{ ...received, asks: true }] };
  const r = await checkMail(root, deps);
  expect(r.report).toMatchObject({ trashed: 0, linked: [{ letter: { id: 't1', kind: 'received', asks: true } }] });
  expect(trashed()).toEqual([]);
  expect(readApplication(folder)!.mail![0]).toMatchObject({ kind: 'received', asks: true });
  expect(readApplication(folder)!.mail![0]!.trash).toBeUndefined();
});

it('tries again to move a receipt that could not be moved', async () => {
  const folder = application('Perle', 'Operations Specialist');
  box.t1 = [{ id: 't1', ...receipt }];
  says.t1 = { application: 'Perle', letters: [received] };
  trashFails = true;
  expect((await checkMail(root, deps)).report.problems).toHaveLength(1);
  expect(readApplication(folder)!.mail![0]!.trash).toBe('wanted');
  trashFails = false;
  await checkMail(root, deps);
  expect(readApplication(folder)!.mail![0]!.trash).toBe('2026-12-01T18:00:00.000Z');
});

it('does not move a receipt marked for the trash before it was known to ask for a step', async () => {
  const folder = application('Perle', 'Operations Specialist');
  box.t1 = [{ id: 't1', ...receipt }];
  says.t1 = { application: 'Perle', letters: [received] };
  trashFails = true;
  await checkMail(root, deps);
  updateApplication(folder, (a) => void (a.mail![0]!.asks = true));
  trashFails = false;
  calls = [];
  await checkMail(root, deps);
  expect(trashed()).toEqual([]);
  expect(readApplication(folder)!.mail![0]!.trash).toBe('wanted');
  // Nor listed as waiting for the trash in the audit.
  expect(mailAudit(root).waiting.trash).toEqual([]);
});

it('never wants a Telegram message or a receipt that asks moved to the Gmail trash', () => {
  const m = { id: 'g1', trash: 'wanted' as const, kind: 'rejected' as const };
  expect(trashWanted(m)).toBe(true);
  expect(trashWanted({ ...m, id: `${TELEGRAM_LETTER}1` })).toBe(false);
  expect(trashWanted({ ...m, kind: 'received', asks: true })).toBe(false);
  expect(trashWanted({ ...m, kind: 'received', asks: false })).toBe(true);
});

it('writes down every change in Gmail, a failed one too, for the audit page', async () => {
  const folder = application('Perle', 'Operations Specialist');
  box.t1 = [{ id: 't1', ...receipt }];
  says.t1 = { application: 'Perle', letters: [received] };
  trashFails = true;
  labelThere = false;
  await checkMail(root, deps);
  const vacancy = { application: 's-Perle-Operations Specialist', company: 'Perle', title: 'Operations Specialist' };
  expect(readAudit()).toMatchObject([
    { action: 'create-label', label: 'B Work', ok: true },
    { action: 'label', label: 'B Work', ok: true, letter: { id: 't1', subject: receipt.subject }, vacancy },
    { action: 'trash', ok: false, error: 'denied', letter: { id: 't1' }, vacancy },
  ]);
  expect(mailAudit(root)).toMatchObject({ waiting: { trash: [{ letter: { id: 't1' } }], label: [] }, letters: [{ company: 'Perle', status: 'applied' }] });
  trashFails = false;
  await checkMail(root, deps);
  expect(readAudit().at(-1)).toMatchObject({ action: 'trash', ok: true, letter: { id: 't1' } });
  const audit = mailAudit(root);
  expect(audit.events.filter((e) => e.restored)).toEqual([]);
  expect(audit.waiting.trash).toEqual([]);

  // Moved before the journal existed: known from the application. (The journal refuses a deletion: its guard taken away here.)
  store().exec('DROP TRIGGER audit_not_deleted; DELETE FROM audit');
  expect(mailAudit(root).events).toMatchObject([{ action: 'trash', ok: true, restored: true, at: readApplication(folder)!.mail![0]!.trash, vacancy }]);
});

it('never moves a conversation, a letter of the user, an uncertain receipt or any other letter; a refusal always', async () => {
  application('Agentplace', 'Programs Lead');
  application('Perle', 'Operations Specialist');
  application('Bain', 'Consultant');
  box.talk = [
    { id: 'talk', from: 'me@gmail.com', subject: 'Application', text: 'Hello Agentplace, my CV', sent: true },
    { id: 'talk2', from: 'n@agentplace.io', subject: 'Re: Application: talk', text: 'Thank you for your application! Agentplace' },
  ];
  says.talk = { application: 'Agentplace', letters: [{}, { kind: 'received', quote: 'Thank you for your application' }] };
  box.mine = [{ id: 'mine', from: 'me@gmail.com', subject: 'My letter', text: 'Perle, we have received your application', sent: true }];
  says.mine = { application: 'Perle', letters: [received] };
  box.unsure = [{ id: 'unsure', ...receipt, subject: 'Perle again' }];
  says.unsure = { application: 'Perle', letters: [{ ...received, sure: false }] };
  box.no = [{ id: 'no', from: 'x@bain.com', subject: 'Update', text: 'Bain will pursue other recruits' }];
  says.no = { application: 'Bain', letters: [{ kind: 'rejected', quote: 'pursue other recruits' }] };
  const r = await checkMail(root, deps);
  expect(r.report.linked).toHaveLength(5);
  expect(r.questions).toEqual([]);
  expect(trashed()).toEqual(['no']);
});

it('sets a mark by the date of the letter, and a later click wins', async () => {
  const bain = application('Bain', 'Consultant');
  const acme = application('Acme', 'PM');
  setMark(acme, { kind: 'interview', value: false, at: '2026-12-01T12:00:00.000Z' });
  box.no = [{ id: 'no', from: 'x@bain.com', subject: 'Update', text: 'Bain will pursue other recruits' }];
  says.no = { application: 'Bain', letters: [{ kind: 'rejected', quote: 'pursue other recruits' }] };
  box.call = [{ id: 'call', from: 'hr@acme.com', subject: 'Interview', text: 'Please choose a time for a call' }];
  says.call = { application: 'Acme', letters: [{ kind: 'interview', quote: 'choose a time' }] };
  await checkMail(root, deps);
  expect(readApplication(bain)).toMatchObject({ status: 'applied', rejectedAt: '2026-12-01T10:00:00.000Z' });
  expect(readApplication(acme)!.interviewAt).toBeUndefined();
  expect(readApplication(acme)!.mail).toHaveLength(1);
});

it('asks when the model is not sure, and saves nothing until the answer', async () => {
  const folder = application('Cambium Assessment', 'Quality Lead');
  box.t1 = [{ id: 't1', from: 'cambiumlearning@myworkday.com', subject: 'Thank You for Applying!', text: 'We have received your application. Cambium Learning Group' }];
  says.t1 = { application: 'Cambium', sure: false, letters: [received] };
  const { questions } = await checkMail(root, deps);
  expect(questions).toMatchObject([{ id: 't1', linked: false, company: 'Cambium Assessment', letters: [{ kind: 'received', asks: false }] }]);
  expect(readApplication(folder)!.mail).toBeUndefined();
  expect(trashed()).toEqual([]);
  // Still asked after the next check.
  expect((await checkMail(root, deps)).questions).toHaveLength(1);

  const r = await answerMail(root, 't1', true, deps);
  expect(r.questions).toEqual([]);
  expect(trashed()).toEqual(['t1']);
  expect(r).toMatchObject({ trashed: 1, linked: [{ company: 'Cambium Assessment', letter: { trash: '2026-12-01T18:00:00.000Z' } }] });
  expect(r.applications[0]!.app.mail![0]).toMatchObject({ kind: 'received', trash: '2026-12-01T18:00:00.000Z' });
  expect((await checkMail(root, deps)).previous).toMatchObject({ trashed: 1, linked: r.linked });
  // A second click does nothing.
  expect(await answerMail(root, 't1', true, deps)).toMatchObject({ linked: [], trashed: 0 });
  expect(trashed()).toEqual(['t1']);
});

it('leaves everything as it is after a no', async () => {
  const folder = application('Cambium Assessment', 'Quality Lead');
  box.t1 = [{ id: 't1', from: 'a@b.com', subject: 'Hello', text: 'Cambium: other recruits' }];
  says.t1 = { application: 'Cambium', sure: false, letters: [{ kind: 'rejected', quote: 'other recruits' }] };
  expect((await checkMail(root, deps)).questions).toHaveLength(1);
  expect(await answerMail(root, 't1', false, deps)).toMatchObject({ questions: [], linked: [], applications: [] });
  expect(readApplication(folder)).not.toHaveProperty('mail');
  expect(readApplication(folder)).not.toHaveProperty('rejectedAt');
  expect((await checkMail(root, deps)).questions).toEqual([]);
});

it('does not ask again after a no when the thread gets a new letter', async () => {
  application('Cambium Assessment', 'Quality Lead');
  box.t1 = [{ id: 't1', from: 'a@b.com', subject: 'Hello', text: 'Cambium' }];
  says.t1 = { application: 'Cambium', sure: false, letters: [{}] };
  expect((await checkMail(root, deps)).questions).toHaveLength(1);
  await answerMail(root, 't1', false, deps);
  box.t1.push({ id: 't1b', from: 'a@b.com', subject: 'Hello again', text: 'Cambium' });
  says.t1.letters = [{}, {}];
  expect(await checkMail(root, deps)).toMatchObject({ questions: [], report: { read: 1 } });
});

it('never saves or marks a letter twice when the list of those dealt with is lost', async () => {
  const folder = application('Bain', 'Consultant');
  box.t1 = [{ id: 't1', from: 'x@bain.com', subject: 'Update', text: 'Bain will pursue other recruits' }];
  says.t1 = { application: 'Bain', letters: [{ kind: 'rejected', quote: 'pursue other recruits' }] };
  expect((await checkMail(root, deps)).report.linked).toMatchObject([{ marked: true }]);
  setMark(folder, { kind: 'rejected', value: false, at: '2026-12-01T19:00:00.000Z' });
  const before = readApplication(folder);
  store().exec("DELETE FROM mail_seen; DELETE FROM doc WHERE key = 'mail-state'");
  expect((await checkMail(root, deps)).report.linked).toEqual([]);
  expect(readApplication(folder)).toEqual(before);
  expect(readLetter(readApplication(folder)!.mail![0]!)).not.toBeNull(); // its text kept in the database, no file
  expect(fs.existsSync(path.join(folder, 'mail'))).toBe(false);
});

it('joins a check that is on its way', async () => {
  application('Perle', 'Operations Specialist');
  box.t1 = [{ id: 't1', ...receipt }];
  says.t1 = { application: 'Perle', letters: [received] };
  const [a, b] = await Promise.all([checkMail(root, deps), checkMail(root, deps)]);
  expect(a).toBe(b);
  expect(calls.map((c) => c.tool)).toEqual(['search_threads', 'get_thread', 'list_labels', 'label_message', 'trash_message']);
});

it('keeps a thread in one vacancy when a question about it is answered during a check', async () => {
  const cambium = application('Cambium Assessment', 'Quality Lead');
  const perle = application('Perle', 'Operations Specialist');
  box.t1 = [{ id: 't1', from: 'a@b.com', subject: 'Hello', text: 'Cambium' }];
  says.t1 = { application: 'Cambium', sure: false, letters: [{}] };
  expect((await checkMail(root, deps)).questions).toHaveLength(1);
  box.t1.push({ id: 't1b', from: 'a@b.com', subject: 'Perle', text: 'Perle' });
  says.t1 = { application: 'Perle', letters: [{}, {}] };
  await checkMail(root, {
    ...deps,
    ask: async (system, user, schema) => {
      if (user.startsWith('APPLICATIONS')) await answerMail(root, 't1', true, deps);
      return deps.ask(system, user, schema);
    },
  });
  expect(readApplication(cambium)!.mail!.map((m) => m.id)).toEqual(['t1', 't1b']);
  expect(readApplication(perle)!.mail).toBeUndefined();
});

it('links a letter that names only another name of the company, given by hand', async () => {
  const folder = application('WhyBrilliant', 'Technical PM');
  box.t1 = [{ id: 't1', from: 'Anna <anna@mail.alteos.com>', subject: 'Next steps', text: 'We would like to talk to you.' }];
  says.t1 = { application: 'WhyBrilliant', letters: [{}] };
  writeApplication(folder, { ...readApplication(folder)!, companies: ['alteos.com'] });
  const r = await checkMail(root, deps);
  expect(prompts.some((p) => p.includes('WhyBrilliant / alteos.com | Technical PM'))).toBe(true);
  expect(r.report.linked.map((l) => l.letter.id)).toEqual(['t1']);
});

it('needs the position when there are several applications to the company', async () => {
  application('BCG', 'BI Product Manager');
  application('BCG', 'People Projects Manager');
  box.t1 = [{ id: 't1', from: 'x@bcg.com', subject: 'One', text: 'BCG: other recruits' }];
  says.t1 = { application: 'BCG | BI', letters: [{ kind: 'rejected', quote: 'other recruits' }] };
  box.t2 = [{ id: 't2', from: 'x@bcg.com', subject: 'Two', text: 'BCG, People Projects Manager: other recruits' }];
  says.t2 = { application: 'BCG | People', letters: [{ kind: 'rejected', quote: 'other recruits' }] };
  const r = await checkMail(root, deps);
  expect(r.questions.map((q) => q.id)).toEqual(['t1']);
  expect(r.report.linked.map((l) => l.title)).toEqual(['People Projects Manager']);
});

it('asks about a status whose quote is not in the letter, and does not write it down before', async () => {
  const folder = application('Bain', 'Consultant');
  box.t1 = [{ id: 't1', from: 'x@bain.com', subject: 'Bain', text: 'Thank you for your time' }];
  says.t1 = { application: 'Bain', letters: [{ kind: 'rejected', quote: 'we said no' }] };
  const r = await checkMail(root, deps);
  expect(r.questions).toMatchObject([{ id: 't1', linked: true, letters: [{ kind: 'rejected' }] }]);
  expect(readApplication(folder)).toMatchObject({ mail: [{ kind: 'other' }] });
  expect(readApplication(folder)!.rejectedAt).toBeUndefined();
  // A newer letter of the same thread (whose first letter has its id) leaves the question.
  box.t1.push({ id: 't1b', from: 'x@bain.com', subject: 'Bain 2', text: 'Best wishes' });
  says.t1 = { application: 'Bain', letters: [{}, {}] };
  expect((await checkMail(root, deps)).questions).toHaveLength(1);
  await answerMail(root, 't1', true, deps);
  expect(readApplication(folder)).toMatchObject({ rejectedAt: '2026-12-01T10:00:00.000Z', mail: [{ id: 't1', kind: 'rejected' }, { id: 't1b', kind: 'other' }] });
});

it('reads only what may be about work', async () => {
  application('Perle', 'Operations Specialist');
  box.digest = [{ id: 'digest', from: 'jobalerts-noreply@linkedin.com', subject: 'Perle is hiring', text: 'SECRET' }];
  box.doctor = [{ id: 'doctor', from: 'clinic@x.pt', subject: 'Consulta', text: 'SECRET' }];
  expect(await checkMail(root, deps)).toMatchObject({ report: { found: 2, digests: 1, notWork: 1, read: 0, problems: [] } });
  expect(calls.some((c) => c.tool === 'get_thread')).toBe(false);
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).not.toContain('Perle is hiring');
});

it('lists the days without a gap', () => {
  expect(daySearches(new Date(2026, 10, 29, 23), new Date(2026, 11, 1, 1))).toEqual([
    'after:2026/11/29 before:2026/11/30', 'after:2026/11/30 before:2026/12/01', 'after:2026/12/01',
  ]);
});

it('takes only the results of the calls it asked for, never what the model says', () => {
  const line = (o: object) => JSON.stringify(o);
  const use = (id: string, input: object, name = 'T') => line({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name, input }] } });
  const result = (id: string, content: string, is_error = false) => line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content, is_error }] } });
  const out = [
    line({ type: 'system', subtype: 'init', tools: ['T'] }),
    use('1', { q: 'b' }), use('2', { q: 'injected' }), use('3', { q: 'a' }), use('4', { q: 'a' }, 'other'),
    result('2', '{"n":0}'),
    line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: '1', content: '<persisted-output> {"n":' }] }, tool_use_result: { content: '{"n":2}' } }),
    result('3', 'no', true), result('4', '{"n":9}'),
    line({ type: 'assistant', message: { content: [{ type: 'text', text: '{"n":7}' }] } }),
    line({ type: 'result', total_cost_usd: 0.5 }),
  ].join('\n');
  expect(readCalls(out, 'T', [{ q: 'a' }, { q: 'b' }, { q: 'c' }])).toEqual({
    hasTool: true, idle: false, costUsd: 0.5, results: [{ error: 'no' }, { data: { n: 2 } }, { error: expect.any(String) }],
    // Made all the same: a write journals it.
    unasked: [{ input: { q: 'injected' }, result: { data: { n: 0 } } }],
  });
});

it('never counts a call of another input as the one asked for, nor a repeat of one done as unasked', () => {
  const line = (o: object) => JSON.stringify(o);
  const use = (id: string, input: object) => line({ type: 'assistant', message: { content: [{ type: 'tool_use', id, name: 'T', input }] } });
  const result = (id: string, content: string) => line({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: id, content }] } });
  const init = line({ type: 'system', subtype: 'init', tools: ['T'] });
  const other = [init, use('1', { messageId: 'B' }), result('1', '{}')].join('\n');
  expect(readCalls(other, 'T', [{ messageId: 'A' }]).results).toEqual([{ error: expect.any(String) }]);
  expect(readCalls(other, 'T', [{ messageId: 'A' }]).unasked).toEqual([{ input: { messageId: 'B' }, result: { data: {} } }]);
  const twice = [init, use('1', { messageId: 'A' }), result('1', '{}'), use('2', { messageId: 'A' }), result('2', '{}')].join('\n');
  expect(readCalls(twice, 'T', [{ messageId: 'A' }])).toMatchObject({ results: [{ data: {} }], unasked: [] });
  const drafts = twice.replaceAll('"T"', '"create_draft"');
  expect(readCalls(drafts, 'create_draft', [{ messageId: 'A' }]).unasked).toEqual([{ input: { messageId: 'A' }, result: { data: {} } }]);
});

it('an unasked draft line names its recipients and leaves the body out; a label line its label', () => {
  const run = { results: [], costUsd: 0, unasked: [{ input: { to: ['a@b.co'], body: 'x'.repeat(900), cc: ['c@d.co'] }, result: { data: { id: '1' } } }, { input: { messageId: 'M', labelIds: ['L1'] }, result: { data: {} } }] };
  expect(unaskedLines(run, 'draft', 'T')[0]).toEqual({ at: 'T', action: 'draft', ok: true, to: 'a@b.co, c@d.co', unasked: '{"to":["a@b.co"],"cc":["c@d.co"]}' });
  expect(unaskedLines(run, 'label', 'T')[1]).toMatchObject({ label: 'L1' });
});

it('journals a write the model made with an input nobody asked for', () => {
  const run = { results: [], costUsd: 0, unasked: [{ input: { messageId: 'B' }, result: { data: {} } }, { input: { messageId: 'C' }, result: { error: 'no' } }] };
  expect(unaskedLines(run, 'trash', 'T')).toEqual([
    { at: 'T', action: 'trash', ok: true, unasked: '{"messageId":"B"}' },
    { at: 'T', action: 'trash', ok: false, error: 'no', unasked: '{"messageId":"C"}' },
  ]);
});

const mails = (folder: string) => (readApplication(folder)!.mail ?? []).map((m) => m.id);

it('links by an address of the vacancy, to or from it, whatever the model says', async () => {
  const decskill = application('Decskill', 'AI Specialist', 'Write to Maria.Costa@decskill.com.');
  const acme = application('Acme', 'PM', 'Contact: hr@acme.com');
  box.sent = [{ id: 'sent', from: 'me@gmail.com', to: ['maria.costa@decskill.com'], subject: 'CA/AI', text: 'My CV', sent: true }];
  box.got = [{ id: 'got', from: 'hr@acme.com', subject: 'Hello', text: 'We chose other people' }];
  says.sent = { sure: false, letters: [{}] };
  says.got = { application: 'Decskill', letters: [{ kind: 'rejected', quote: 'chose other people' }] };
  const r = await checkMail(root, deps);
  expect(r).toMatchObject({ questions: [], report: { read: 2, unlinked: [] } });
  expect(mails(decskill)).toEqual(['sent']);
  expect(mails(acme)).toEqual(['got']);
  expect(readApplication(acme)!.rejectedAt).toBeDefined();
  expect(r.report.linked.map((l) => l.application).sort()).toEqual(['s-Acme-PM', 's-Decskill-AI Specialist']);
});

it('asks about a letter from an address the user unlinked from another vacancy', async () => {
  const a = application('Acme', 'PM', 'No address');
  const b = application('Acme', 'Analyst', 'Contact: hr@acme.com');
  updateApplication(a, (x) => void (x.emailsRemoved = ['hr@acme.com']));
  box.got = [{ id: 'got', from: 'HR@acme.com', subject: 'Hello', text: 'We chose other people' }];
  // Even when the model is sure of it.
  says.got = { application: 'Analyst', sure: true, letters: [{ kind: 'rejected', quote: 'chose other people' }] };
  const r = await checkMail(root, deps);
  expect(mails(b)).toEqual([]);
  expect(r.questions).toHaveLength(1);
});

it('finds the address in an analysis of the vacancy too', async () => {
  const folder = application('Unknown', 'PM', 'No address here');
  const sessionsDir = path.join(root, 'sessions');
  fs.mkdirSync(path.join(sessionsDir, 's-Unknown-PM'), { recursive: true });
  putText(path.join(sessionsDir, 's-Unknown-PM'), '# PM\n\n## Описание\n\njordan@ensitech.com');
  box.t1 = [{ id: 't1', from: 'me@gmail.com', to: ['jordan@ensitech.com'], subject: 'My CV', text: 'Hello', sent: true }];
  says.t1 = { letters: [{}] };
  await checkMail(root, { ...deps, sessionsDir });
  expect(mails(folder)).toEqual(['t1']);
});

it('reads a letter left out before once again for its address, and answers an old question by it', async () => {
  const perle = application('Perle', 'Operations Specialist');
  const late = application('Decskill', 'AI Specialist');
  const asked = application('Cambium Assessment', 'Quality Lead');
  box.perle = [{ id: 'perle', ...receipt }];
  says.perle = { application: 'Perle', letters: [received] };
  box.late = [{ id: 'late', from: 'me@gmail.com', to: ['a.b@decskill.com'], subject: 'CA/AI', text: 'My CV', sent: true }];
  box.asked = [{ id: 'asked', from: 'q@jobs.com', subject: 'Question', text: 'Cambium' }];
  says.asked = { application: 'Cambium', sure: false, letters: [{}] };
  expect((await checkMail(root, deps)).questions).toHaveLength(1);
  expect([mails(perle), mails(late)]).toEqual([['perle'], []]);

  putText(late, '## Описание\n\na.b@decskill.com');
  putText(asked, '## Описание\n\nq@jobs.com');
  says.late = { letters: [{}] };
  expect(await checkMail(root, deps)).toMatchObject({ questions: [], report: { found: 0, read: 1 } });
  expect([mails(late), mails(asked)]).toEqual([['late'], ['asked']]);
  expect((await checkMail(root, deps)).report.read).toBe(0);
});

it('never takes the own address or a no-reply one for a contact', async () => {
  const perle = application('Perle', 'Operations Specialist');
  const other = application('Other', 'PM', 'me@gmail.com, no-reply@ats.rippling.com');
  box.t1 = [{ id: 't1', ...receipt }];
  says.t1 = { application: 'Perle', letters: [received] };
  await checkMail(root, deps);
  box.doctor = [{ id: 'doctor', from: 'clinic@x.pt', subject: 'Consulta', text: 'SECRET' }];
  box.self = [{ id: 'self', from: 'me@gmail.com', to: ['me@gmail.com'], subject: 'Note', text: 'SECRET', sent: true }];
  expect((await checkMail(root, deps)).report).toMatchObject({ found: 2, read: 0 });
  expect([mails(perle), mails(other)]).toEqual([['t1'], []]);
});

it('does not decide by the address alone when several vacancies have it, or the letter names another position', async () => {
  const one = application('Agency', 'Data Manager', 'x@agency.com');
  const two = application('Client', 'Scrum Master', 'x@agency.com');
  const acme = application('Acme', 'Data Lead', 'hr@acme.com');
  const acme2 = application('Acme', 'Delivery Lead');
  box.vague = [{ id: 'vague', from: 'x@agency.com', subject: 'Hi', text: 'Hello' }];
  says.vague = { application: 'Agency', letters: [{}] };
  box.named = [{ id: 'named', from: 'x@agency.com', subject: 'Scrum Master role', text: 'Hello' }];
  says.named = { application: 'Client', letters: [{}] };
  box.other = [{ id: 'other', from: 'hr@acme.com', subject: 'Delivery Lead at Acme', text: 'Hello' }];
  says.other = { application: 'Acme | Delivery', letters: [{}] };
  const r = await checkMail(root, deps);
  expect(r.questions.map((q) => q.id)).toEqual(['vague']);
  expect([one, two, acme, acme2].map(mails)).toEqual([[], ['named'], [], ['other']]);
});

it('keeps a no of the user against the address', async () => {
  const folder = application('Cambium Assessment', 'Quality Lead');
  box.t1 = [{ id: 't1', from: 'a@b.com', subject: 'Hello', text: 'Cambium' }];
  says.t1 = { application: 'Cambium', sure: false, letters: [{}] };
  expect((await checkMail(root, deps)).questions).toHaveLength(1);
  await answerMail(root, 't1', false, deps);
  putText(folder, '## Описание\n\na@b.com');
  box.t1.push({ id: 't1b', from: 'a@b.com', subject: 'Hello again', text: 'Hi' });
  says.t1 = { application: 'Cambium', letters: [{}, {}] };
  expect(await checkMail(root, deps)).toMatchObject({ questions: [], report: { read: 1 } });
  expect(mails(folder)).toEqual([]);
});

it('compares addresses as Gmail lists them', () => {
  expect(addressesIn('Sam.Lee@DataCrunch.io, samlee@datacrunch.io; (hiring@exante.eu). medium.com/@x')).toEqual(['samlee@datacrunch.io', 'hiring@exante.eu']);
});

it('says how far it is while it goes on', async () => {
  application('Perle', 'Operations Specialist');
  box.t1 = [{ id: 't1', ...receipt }];
  says.t1 = { application: 'Perle', letters: [received] };
  const steps: string[] = [];
  const shares: number[] = [];
  const note = () => {
    const p = mailProgress(root)!;
    steps.push(`${p.step} ${p.done}/${p.total}`);
    shares.push(p.share);
  };
  await checkMail(root, { ...deps, gmail: (t, i) => (note(), gmail(t, i)), ask: (a, b, c) => (note(), deps.ask(a, b, c)) });
  expect(steps).toEqual(['list 0/0', 'choose 0/0', 'read 0/1', 'judge 0/1', 'trash 1/1', 'trash 1/1', 'trash 1/1']); // the label: found, set; the trash
  expect(shares).toEqual([...shares].sort((a, b) => a - b));
  expect(mailProgress(root)).toBeNull();
});

/** appliedAt is 2026-11-30T11:00:00Z. */
const letter = (id: string, text: string, date = '2026-12-01T10:00:00Z') => [{ id, from: `${id}@jobs.com`, subject: `About ${id}`, text, date }];
const anHour = (time: string) => `2026-11-30T${time}Z`;

it('links by a word that only this company has, not by one other vacancies have too', async () => {
  const cambium = application('Cambium Assessment', 'Quality Lead');
  const trade = application('Trade Nation', 'Head of Data');
  application('Perle', 'Operations', 'You will work with trade partners');
  box.c = letter('c', 'Cambium Learning Group thanks you');
  says.c = { application: 'Cambium', letters: [{}] };
  box.t = letter('t', 'We trade with you');
  says.t = { application: 'Trade', letters: [{}] };
  const r = await checkMail(root, deps);
  expect(r.questions).toEqual([]);
  expect(r.report.unlinked.map((l) => l.id)).toEqual(['t']);
  expect([mails(cambium), mails(trade)]).toEqual([['c'], []]);
});

it('takes the position alone for nothing, not even for a question', async () => {
  const folder = application('On The Spot Development', 'Senior Technical Delivery Manager');
  box.t1 = letter('t1', 'The Senior Technical Delivery Manager position');
  says.t1 = { application: 'On The Spot', letters: [{}] };
  expect(await checkMail(root, deps)).toMatchObject({ questions: [], report: { unlinked: [{ id: 't1' }] } });
  expect(mails(folder)).toEqual([]);
});

it.each([
  ['10:56:00', true], // the form is sent before the click
  ['10:54:00', false],
  ['11:09:00', true],
  ['11:11:00', false],
])('with the company named, the time (%s) makes up for a model that is not sure: %s', async (time, linked) => {
  const folder = application('Perle', 'Operations Specialist');
  box.t1 = letter('t1', 'Perle thanks you', anHour(time));
  says.t1 = { application: 'Perle', sure: false, letters: [{}] };
  expect((await checkMail(root, deps)).questions).toHaveLength(linked ? 0 : 1);
  expect(mails(folder)).toEqual(linked ? ['t1'] : []);
});

it('with the company named, the position does not make up for a model that is not sure: asked', async () => {
  const folder = application('Acme', 'Senior Project Manager');
  box.t1 = letter('t1', 'Acme invites you to an interview for the Senior Project Manager, Payments role');
  says.t1 = { application: 'Acme', sure: false, letters: [{}] };
  expect((await checkMail(root, deps)).questions.map((q) => q.id)).toEqual(['t1']);
  expect(mails(folder)).toEqual([]);
});

it('without the company needs the position, the time and a sure model; the time alone is asked about', async () => {
  const both = application('Hidden client', 'Delivery Manager');
  const alone = application('Other client', 'Data Lead');
  box.both = letter('both', 'The Delivery Manager role', anHour('11:01:00'));
  says.both = { application: 'Hidden', letters: [{}] };
  box.alone = letter('alone', 'Thank you', anHour('11:01:00'));
  says.alone = { application: 'Other', letters: [{}] };
  expect((await checkMail(root, deps)).questions.map((q) => q.id)).toEqual(['alone']);
  expect([mails(both), mails(alone)]).toEqual([['both'], []]);
});

it('tells two applications to a company apart by the time, unless both were sent then', async () => {
  const first = application('BCG', 'BI Product Manager');
  const second = application('BCG', 'People Projects Manager');
  const sentAt = (folder: string, at: string) => setMark(folder, { kind: 'applied', value: true, at });
  sentAt(second, anHour('13:00:00'));
  box.t1 = letter('t1', 'BCG thanks you', anHour('13:01:00'));
  says.t1 = { application: 'BCG | People', letters: [{}] };
  expect((await checkMail(root, deps)).questions).toEqual([]);
  expect([mails(first), mails(second)]).toEqual([[], ['t1']]);
  sentAt(first, anHour('13:02:00'));
  box.t2 = letter('t2', 'BCG thanks you again', anHour('13:03:00'));
  says.t2 = { application: 'BCG | People', letters: [{}] };
  expect((await checkMail(root, deps)).questions.map((q) => q.id)).toEqual(['t2']);
});

it('looks at the open questions again: links them, drops them or leaves them', async () => {
  const perle = application('Perle', 'Operations Specialist');
  const spot = application('On The Spot Development', 'Delivery Manager');
  box.later = letter('later', 'Perle thanks you', anHour('12:00:00'));
  says.later = { application: 'Perle', sure: false, letters: [{}] };
  box.stays = letter('stays', 'Perle says hello');
  says.stays = { application: 'Perle', sure: false, letters: [{}] };
  expect((await checkMail(root, deps)).questions).toHaveLength(2);
  // One asked by older rules.
  changeState((state) => {
    const old = { ...state.questions[0]!.letters[0]!, id: 'old', threadId: 'old', from: 'old@jobs.com', subject: 'Delivery Manager', text: '' };
    state.questions.push({ id: 'old', application: 's-On The Spot Development-Delivery Manager', linked: false, letters: [old] });
  });
  setMark(perle, { kind: 'applied', value: true, at: anHour('12:01:00') });
  prompts = [];
  const r = await checkMail(root, deps);
  expect(r.questions.map((q) => q.id)).toEqual(['stays']);
  expect(r.report).toMatchObject({ read: 0, linked: [{ letter: { id: 'later' } }], unlinked: [{ id: 'old' }] });
  expect([mails(perle), mails(spot), prompts]).toEqual([['later'], [], []]);
});

const emails = (folder: string) => Object.fromEntries((readApplication(folder)!.emails ?? []).map((e) => [e.address, e.source]));
/** Links a letter from this address to the application. */
async function learn(from: string, company: string, text = `${company} says hello`) {
  box.first = [{ id: 'first', from, subject: 'First', text }];
  says.first = { application: company, letters: [{}] };
  expect((await checkMail(root, deps)).report.linked.map((l) => l.letter.id)).toContain('first');
}

it('keeps the addresses of the vacancy and of its letters, but not those of services, no-reply or the user', async () => {
  const folder = application('Verda', 'TPM', 'Write to Jobs@verda.com (no-reply@verda.com).');
  box.t1 = [
    { id: 't1', from: 'me.too@gmail.com', to: ['sam.lee@datacrunch.io'], subject: 'Verda', text: 'Hello Verda', sent: true },
    { id: 't2', from: 'verda@myworkday.com', subject: 'Re: Verda', text: 'Regards, Ann ann@verda.com; help: support@app.bamboohr.com', to: ['me@gmail.com', 'jobs@verda.com', 'notifications@calendly.com'] },
  ];
  says.t1 = { application: 'Verda', letters: [{}, {}] };
  await checkMail(root, deps);
  expect(emails(folder)).toEqual({
    'jobs@verda.com': 'vacancy', 'sam.lee@datacrunch.io': 'letter', 'verda@myworkday.com': 'letter', 'ann@verda.com': 'letter',
  });
});

it('links a later letter by an address of the letters, also one in a signature', async () => {
  const folder = application('Verda', 'TPM');
  await learn('hr@verda.com', 'Verda', 'Verda says hello. Ann.Lee@agency.com');
  box.t1 = letter('t1', 'A short update');
  box.t1[0]!.from = 'ann.lee@agency.com';
  says.t1 = { sure: false, letters: [{}] };
  await checkMail(root, deps);
  expect(mails(folder)).toEqual(['first', 't1']);
});

it('never links by the address of a service that writes for many companies', async () => {
  const folder = application('Torrero', 'Delivery Manager');
  await learn('notifications@app.bamboohr.com', 'Torrero');
  box.t1 = [{ id: 't1', from: 'notifications@app.bamboohr.com', subject: 'Second', text: 'Another company thanks you' }];
  says.t1 = { letters: [{}] };
  expect((await checkMail(root, deps)).report.unlinked.map((l) => l.id)).toEqual(['t1']);
  expect([mails(folder), emails(folder)]).toEqual([['first'], {}]);
});

it('takes an address of the letters for the whole company: the position or the time chooses the vacancy', async () => {
  const bi = application('BCG', 'BI Product Manager');
  const people = application('BCG', 'People Projects Manager');
  await learn('hr@bcg.com', 'BCG | BI', 'BCG, BI Product Manager');
  box.vague = [{ id: 'vague', from: 'hr@bcg.com', subject: 'Vague', text: 'Hello' }];
  says.vague = { application: 'BCG | BI', letters: [{}] };
  box.named = [{ id: 'named', from: 'hr@bcg.com', subject: 'Named', text: 'The People Projects Manager role' }];
  says.named = { application: 'BCG | People', letters: [{}] };
  expect((await checkMail(root, deps)).questions.map((q) => q.id)).toEqual(['vague']);
  expect([mails(bi), mails(people)]).toEqual([['first'], ['named']]);
});

it('asks when the model chose another application than the address of the letters, and follows a named company', async () => {
  const one = application('Verda', 'TPM');
  const two = application('Perle', 'Operations Specialist');
  await learn('recruiter@agency.com', 'Verda');
  box.differs = [{ id: 'differs', from: 'recruiter@agency.com', subject: 'Differs', text: 'Hello' }];
  says.differs = { application: 'Perle', letters: [{}] };
  box.named = [{ id: 'named', from: 'recruiter@agency.com', subject: 'Named', text: 'Perle would like to talk' }];
  says.named = { application: 'Perle', letters: [{}] };
  const { questions } = await checkMail(root, deps);
  expect(questions).toMatchObject([{ id: 'differs' }]);
  expect([mails(one), mails(two)]).toEqual([['first'], ['named']]);
});

it('takes the addresses of letters saved before there was such a list', async () => {
  const folder = application('Verda', 'TPM');
  await learn('hr@verda.com', 'Verda', 'Verda. Ann: ann@verda.com');
  const { emails: _, ...app } = readApplication(folder)!;
  writeApplication(folder, app);
  await checkMail(root, deps);
  expect(emails(folder)).toEqual({ 'hr@verda.com': 'letter', 'ann@verda.com': 'letter' });
});

it('reads a saved letter back, also when its text looks like its head', async () => {
  const folder = application('Verda', 'TPM');
  const text = 'Verda writes\n\nTo: nobody\n\nGmail: x\n\nBye';
  await learn('hr@verda.com', 'Verda', text);
  const [ref] = readApplication(folder)!.mail!;
  expect(readLetter(ref!)).toEqual({ to: 'me@gmail.com', text });
  expect(readLetter({ id: 'none' })).toBeNull();
  // The files attached, without invitations, signatures and their pictures.
  store().prepare('INSERT INTO letter_text (message_id, text) VALUES (?, ?)').run('files', '# PM\n\nFrom: a@b.c\nTo: me@gmail.com\nAttachments: invite.ics, Job Description, image001.png, CV.docx, CV.docx, smime.p7s, signature.asc, image_1_0da6\n\nHello\n');
  expect(readLetter({ id: 'files' })).toEqual({ to: 'me@gmail.com', text: 'Hello', files: ['Job Description', 'CV.docx'] });
});

// ---- By hand (mail-link.ts)

const refusal = { from: 'anna@perle.com', subject: 'Your application', text: 'Hello, we will not move forward.' };
const refused = { kind: 'rejected' as const, quote: 'we will not move forward' };
const mailOf = (folder: string) => (readApplication(folder)!.mail ?? []).map((m) => m.id);
const texts = (dir: string) => (fs.existsSync(dir) ? fs.readdirSync(dir) : []);

it('links a conversation the user chose: whole, with its mark, whatever the model says about the vacancy', async () => {
  const perle = application('Perle', 'Lead');
  application('Bain', 'Consultant');
  box.t1 = [{ id: 't1', ...refusal }];
  says.t1 = { letters: [refused] };
  const r = await linkThread(root, perle, 't1', deps);
  expect(prompts.at(-1)).toMatch(/THREAD 1 \(known: application \d\)/);
  expect(r).toMatchObject({ questions: [], trashed: 1, problems: [], linked: [{ company: 'Perle', marked: true }], applications: [{ folder: perle }] }); // a refusal goes to the trash
  expect(readApplication(perle)).toMatchObject({ rejectedAt: '2026-12-01T10:00:00.000Z', emails: [{ address: 'anna@perle.com', source: 'letter' }] });
  // A check has nothing to do with it.
  calls = [];
  expect((await checkMail(root, deps)).report).toMatchObject({ found: 0, linked: [] });
  // Again: nothing is read or saved twice.
  calls = [];
  await linkThread(root, perle, 't1', deps);
  expect(calls).toEqual([]);
  expect(mailOf(perle)).toEqual(['t1']);
});

it('keeps whether a letter waits for the user, and the time of the interview it names', async () => {
  const perle = application('Perle', 'Lead');
  box.t1 = [{ id: 't1', from: 'anna@perle.com', subject: 'Video interview', text: 'Please complete the interview by 07-12-2026.' }];
  says.t1 = { letters: [{ kind: 'interview', quote: 'Please complete the interview', asks: true, meeting: '2026-12-07', deadline: true, held: false } as any] };
  await linkThread(root, perle, 't1', deps);
  box.t2 = [{ id: 't2', from: 'anna@perle.com', subject: 'Thank you', text: 'Thank you for completing the interview.' }];
  says.t2 = { letters: [{ asks: false, meeting: '', deadline: false, held: true } as any] };
  await linkThread(root, perle, 't2', deps);
  expect(readApplication(perle)!.mail).toMatchObject([
    { id: 't1', kind: 'interview', asks: true, meeting: { at: '2026-12-07', by: true } },
    { id: 't2', kind: 'other', asks: false, meeting: { at: '', held: true } },
  ]);
});

it('reads the time of a calendar invitation attached to a letter (its text has none), and keeps it in the saved letter', async () => {
  const perle = application('Perle', 'Lead');
  const ics = 'BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VTIMEZONE\r\nBEGIN:STANDARD\r\nDTSTART:16010101T030000\r\nEND:STANDARD\r\nEND:VTIMEZONE\r\nBEGIN:VEVENT\r\nSUMMARY:Intro\r\nDTSTART;TZID=Central Europe Standard \r\n Time:20261210T123000\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n';
  box.t1 = [{ id: 't1', from: 'anna@perle.com', subject: 'Introduction to Perle', text: 'Microsoft Teams meeting\nJoin: https://teams.microsoft.com/x', ics }];
  says.t1 = { letters: [{ kind: 'interview', quote: 'Microsoft Teams meeting', meeting: '2026-12-10T12:30:00+01:00' } as any] };
  await linkThread(root, perle, 't1', deps);
  const line = 'Calendar invitation attached (invite.ics): starts 2026-12-10T12:30 (time zone: Central Europe Standard Time)';
  expect(prompts.at(-1)).toContain(line);
  expect(readLetter(readApplication(perle)!.mail![0]!)!.text).toContain(line);
  expect(readApplication(perle)!.mail![0]).toMatchObject({ meeting: { at: '2026-12-10T12:30:00+01:00' } });
  // The downloaded file is not left behind.
  expect(fs.readdirSync(path.join(root, '.claude/projects/p/s/tool-results'))).toEqual([]);
});

it('reads an invitation: its start in UTC, a day, a cancellation; nothing without a start', () => {
  const ev = (lines: string) => `BEGIN:VCALENDAR\n${lines}\nEND:VCALENDAR`;
  expect(inviteLine(ev('BEGIN:VEVENT\nDTSTART:20261210T113000Z\nEND:VEVENT'), 'a.ics')).toBe('Calendar invitation attached (a.ics): starts 2026-12-10T11:30:00Z');
  expect(inviteLine(ev('BEGIN:VEVENT\nDTSTART;VALUE=DATE:20261210\nSTATUS:CANCELLED\nEND:VEVENT'), 'a.ics')).toBe('Calendar invitation attached (a.ics): starts 2026-12-10, cancelled');
  expect(inviteLine(ev('METHOD:CANCEL\nBEGIN:VEVENT\nDTSTART;TZID="Europe/Lisbon":20261210T113000\nEND:VEVENT'), 'a.ics')).toBe('Calendar invitation attached (a.ics): starts 2026-12-10T11:30 (time zone: Europe/Lisbon), cancelled');
  expect(inviteLine(ev('BEGIN:VEVENT\nDTSTART;TZID="(UTC+00:00) Dublin, Edinburgh, Lisbon, London":20261210T123000\nEND:VEVENT'), 'a.ics')).toBe('Calendar invitation attached (a.ics): starts 2026-12-10T12:30 (time zone: (UTC+00:00) Dublin, Edinburgh, Lisbon, London)');
  expect(inviteLine(ev('BEGIN:VTIMEZONE\nDTSTART:16010101T030000\nEND:VTIMEZONE'), 'a.ics')).toBeNull();
});

it('moves a receipt linked by hand to the trash, and asks what an unclear letter means', async () => {
  const perle = application('Perle', 'Lead');
  box.t1 = [{ id: 't1', ...receipt }];
  says.t1 = { letters: [received] };
  expect((await linkThread(root, perle, 't1', deps)).trashed).toBe(1);
  expect(trashed()).toEqual(['t1']);
  box.t2 = [{ id: 't2', ...refusal, subject: 'Maybe' }];
  says.t2 = { letters: [{ ...refused, sure: false }] };
  const r = await linkThread(root, perle, 't2', deps);
  expect(r.questions).toMatchObject([{ id: 't2', linked: true, company: 'Perle' }]);
  expect(readApplication(perle)!.rejectedAt).toBeUndefined();
});

it('saves nothing when the conversation cannot be read', async () => {
  const perle = application('Perle', 'Lead');
  const failing: MailDeps = { ...deps, gmail: async () => ({ costUsd: 0, results: [{ error: 'denied' }] }) };
  await expect(linkThread(root, perle, 't1', failing)).rejects.toThrow('denied');
  expect(readApplication(perle)!.mail).toBeUndefined();
});

it('moves a conversation from another vacancy with its text, mark, addresses and question, without Gmail', async () => {
  const perle = application('Perle', 'Lead');
  const bain = application('Bain', 'Consultant');
  box.t1 = [{ id: 't1', ...refusal }, { id: 't1b', ...refusal, subject: 'Re: more', date: '2026-12-01T12:00:00Z' }];
  says.t1 = { letters: [refused, { kind: 'interview', quote: 'Hello', sure: false }] };
  await linkThread(root, bain, 't1', deps);
  expect(readApplication(bain)!.rejectedAt).toBeDefined();
  calls = [];
  const r = await linkThread(root, perle, 't1', deps);
  expect(calls).toEqual([]);
  expect(r.applications.map((a) => a.folder).sort()).toEqual([bain, perle].sort());
  expect(r.questions).toMatchObject([{ id: 't1b', company: 'Perle' }]);
  expect(readApplication(perle)).toMatchObject({ rejectedAt: '2026-12-01T10:00:00.000Z', emails: [{ address: 'anna@perle.com' }] });
  expect(readApplication(bain)).toMatchObject({ mail: [], emails: [] });
  expect(readApplication(bain)!.rejectedAt).toBeUndefined();
  expect(texts(path.join(bain, 'mail'))).toEqual([]);
  expect(readLetter(readApplication(perle)!.mail![0]!)!.text).toBe(refusal.text);
});

it('takes a conversation away without losing it, and puts it back even when Gmail has it no more', async () => {
  const perle = application('Perle', 'Lead');
  box.t1 = [{ id: 't1', ...refusal }];
  says.t1 = { application: 'Perle', letters: [refused] };
  await checkMail(root, deps);
  expect(mailOf(perle)).toEqual(['t1']);
  await unlinkThread(root, perle, 't1', deps);
  expect(readApplication(perle)).toMatchObject({ mail: [], emails: [] });
  expect(readApplication(perle)!.rejectedAt).toBeUndefined();
  expect(readLetter(readState().unlinked![0]!)!.text).toBe(refusal.text); // kept, nothing moved on the disk
  expect(texts(path.join(root, 'mail'))).toEqual([]);

  // A new letter: the automatic check does not link it there again, nor asks.
  box.t1.push({ id: 't1b', ...refusal, date: '2026-12-01T12:00:00Z' });
  expect(await checkMail(root, deps)).toMatchObject({ questions: [], report: { read: 1, linked: [] } });
  expect(mailOf(perle)).toEqual([]);

  const down: MailDeps = { ...deps, gmail: async () => { throw new Error('gone'); } };
  expect(await searchMail(root, 'anna application', down)).toMatchObject({ problem: 'gone', threads: [{ threadId: 't1', letters: 1 }] });
  const r = await linkThread(root, perle, 't1', down);
  expect(r.problems).toHaveLength(1);
  expect(mailOf(perle)).toEqual(['t1']);
  expect(readApplication(perle)!.rejectedAt).toBe('2026-12-01T10:00:00.000Z');
  expect(readLetter(readApplication(perle)!.mail![0]!)!.text).toBe(refusal.text);
  expect(readState().unlinked).toEqual([]);

  // With Gmail it also gets the letters that came while it was away.
  await unlinkThread(root, perle, 't1', deps);
  says.t1 = { letters: [refused, refused] };
  await linkThread(root, perle, 't1', deps);
  expect(mailOf(perle)).toEqual(['t1', 't1b']);
});

it('keeps a mark the user clicked, and one that another letter says too, when a letter is taken away', async () => {
  const perle = application('Perle', 'Lead');
  for (const [id, date] of [['t1', '2026-12-01T10:00:00Z'], ['t2', '2026-12-01T11:00:00Z']] as const) {
    box[id] = [{ id, ...refusal, subject: id, date }];
    says[id] = { letters: [refused] };
    await linkThread(root, perle, id, deps);
  }
  await unlinkThread(root, perle, 't1', deps);
  expect(readApplication(perle)).toMatchObject({ rejectedAt: '2026-12-01T11:00:00.000Z', emails: [{ address: 'anna@perle.com' }] });
  setMark(perle, { kind: 'rejected', value: true, at: '2026-12-01T13:00:00.000Z' });
  await unlinkThread(root, perle, 't2', deps);
  expect(readApplication(perle)!.rejectedAt).toBe('2026-12-01T13:00:00.000Z');
});

it('finds conversations in Gmail and says what they are linked to', async () => {
  const perle = application('Perle', 'Lead');
  box.t1 = [{ id: 't1', ...refusal }];
  says.t1 = { letters: [refused] };
  await linkThread(root, perle, 't1', deps);
  box['1a232691bef891dc'] = [{ id: 'x', from: 'b@bain.com', subject: 'Bain', text: '' }];
  calls = [];
  const { threads, problem } = await searchMail(root, '  from:x \n y ', deps);
  expect(problem).toBeUndefined();
  expect(calls[0]!.inputs).toEqual([{ query: 'from:x y', pageSize: 25 }]);
  expect(threads.find((t) => t.threadId === 't1')).toMatchObject({ date: '', linked: { company: 'Perle', application: 's-Perle-Lead' } });
  expect(threads.find((t) => t.threadId !== 't1')!.date.slice(0, 16)).toBe('2026-12-01T16:21');
  expect(threads.find((t) => t.threadId !== 't1')!.linked).toBeUndefined();
  await expect(searchMail(root, ' ', deps)).rejects.toThrow();
});

const labelCalls = () => calls.filter((c) => c.tool === 'label_message').flatMap((c) => c.inputs);

it('labels every conversation about work «B Work», those linked before too, and tries again what failed', async () => {
  const folder = application('Perle', 'Operations Specialist');
  // Linked before labels were set.
  writeApplication(folder, { ...readApplication(folder)!, mail: [{ id: 'old', threadId: 'old', url: viewUrl, date: '2026-11-30T12:00:00Z', from: 'x@perle.com', subject: 'Hi', kind: 'other', file: 'mail/x.md' }] });
  box.t1 = [{ id: 't1', ...receipt }];
  says.t1 = { application: 'Perle', letters: [received] };
  box.job = [{ id: 'job', from: 'anna@agency.com', subject: 'A role for you', text: 'Would you be open to a PM role at Acme?' }];
  says.job = { letters: [{}] };
  (says.job as any).work = true;
  box.shop = [{ id: 'shop', from: 'news@shop.com', subject: 'Sale', text: 'Shoes' }];
  says.shop = { letters: [{}] };
  labelFails = true;
  const first = await checkMail(root, { ...deps, ask: withWork(deps.ask) });
  expect(first.report.problems.join()).toMatch(/B Work/);
  expect(first.report.labeled).toBe(0);
  calls = [];
  labelFails = false;
  const r = await checkMail(root, { ...deps, ask: withWork(deps.ask) });
  expect(calls.filter((c) => c.tool === 'list_labels')).toHaveLength(1); // the id is looked up again after a failure
  expect(labelCalls().map((i) => i.messageId).sort()).toEqual(['job', 'old', 't1']);
  expect(labelCalls().every((i) => i.labelIds[0] === 'Label_work')).toBe(true);
  expect(r.report.labeled).toBe(3);
  expect(r.report.labeledLetters!.map((l) => l.subject).sort()).toEqual(['A role for you', 'Hi', receipt.subject].sort());
  calls = [];
  await checkMail(root, deps);
  expect(labelCalls()).toEqual([]);
});

it('makes the label when there is none, and keeps its id', async () => {
  application('Perle', 'Operations Specialist');
  labelThere = false;
  box.t1 = [{ id: 't1', ...receipt }];
  says.t1 = { application: 'Perle', letters: [received] };
  await checkMail(root, deps);
  expect(calls.find((c) => c.tool === 'create_label')?.inputs).toEqual([{ displayName: 'B Work' }]);
  expect(labelCalls()).toEqual([{ messageId: 't1', labelIds: ['Label_new'] }]);
  box.t2 = [{ id: 't2', ...receipt, subject: 'Again' }];
  says.t2 = { application: 'Perle', letters: [received] };
  calls = [];
  await checkMail(root, deps);
  expect(calls.map((c) => c.tool)).not.toContain('list_labels');
  expect(labelCalls()).toEqual([{ messageId: 't2', labelIds: ['Label_new'] }]);
});

it('moves a refusal saved before to the trash, never a letter of the user or one taken back from the trash', async () => {
  const folder = application('Perle', 'Operations Specialist');
  const letter = (id: string, more: object) => ({ id, threadId: id, url: viewUrl, date: '2026-11-30T12:00:00Z', from: 'x@perle.com', subject: 'No', kind: 'rejected' as const, file: `mail/${id}.md`, ...more });
  for (const id of ['r1', 'r2', 'r3']) store().prepare('INSERT INTO letter_text (message_id, text) VALUES (?, ?)').run(id, 'x');
  writeApplication(folder, { ...readApplication(folder)!, mail: [letter('r1', {}), letter('r2', { trash: '2026-11-30T13:00:00Z' }), letter('r3', { from: 'me@gmail.com' })] });
  const r = await checkMail(root, deps);
  expect(trashed()).toEqual(['r1']);
  expect(r.report.trashedLetters).toEqual([expect.objectContaining({ id: 'r1', subject: 'No' })]);
});

/** The fake model with `work` from `says`. */
function withWork(ask: MailDeps['ask']): MailDeps['ask'] {
  return async (system, user, schema) => {
    const r = await ask(system, user, schema);
    if (!user.startsWith('APPLICATIONS')) return r;
    const threads = (r.result as any).threads.map((t: any, i: number) => {
      const chunk = user.split('=== THREAD ').slice(1)[i]!;
      const id = Object.keys(says).find((k) => chunk.includes(`Subject: ${box[k]!.at(-1)!.subject}`))!;
      return { ...t, work: !!(says[id] as any).work, offer: !!(says[id] as any).offer };
    });
    return { ...r, result: { threads } as any };
  };
}

it('reports the vacancies marked "sent" by the letters and the addresses saved to them', async () => {
  const folder = application('Perle', 'Operations Specialist');
  writeApplication(folder, { ...readApplication(folder)!, status: 'ready', appliedAt: undefined });
  box.t1 = [{ id: 't1', from: 'anna@perle.com', subject: 'Thank you for applying to Perle', text: 'Thank you for applying to Perle! We have received your application.' }];
  says.t1 = { application: 'Perle', letters: [received] };
  const r = await checkMail(root, deps);
  expect(r.report.sentMarked).toEqual([{ application: 's-Perle-Operations Specialist', company: 'Perle', title: 'Operations Specialist', at: '2026-12-01T10:00:00.000Z' }]);
  expect(r.report.newEmails).toEqual([expect.objectContaining({ company: 'Perle', addresses: ['anna@perle.com'] })]);
  expect(readApplication(folder)).toMatchObject({ status: 'applied', appliedBy: 'letter' });
  // Once: the next check has nothing new to say.
  const again = await checkMail(root, deps);
  expect(again.report).toMatchObject({ sentMarked: [], newEmails: [] });
});

it('a yes about the vacancy does not confirm a kind the code was not sure of: that is asked on its own', async () => {
  const folder = application('Cambium Assessment', 'Quality Lead');
  box.t1 = [{ id: 't1', from: 'a@b.com', subject: 'Hello', text: 'Cambium: thanks for your time' }];
  // The quote is not in the letter: the kind is not sure.
  says.t1 = { application: 'Cambium', sure: false, letters: [{ kind: 'rejected', quote: 'we chose others' }] };
  // Shown as what a yes saves.
  expect((await checkMail(root, deps)).questions).toMatchObject([{ id: 't1', linked: false, letters: [{ kind: 'other' }] }]);
  const r = await answerMail(root, 't1', true, deps);
  expect(readApplication(folder)!.mail).toMatchObject([{ id: 't1', kind: 'other' }]);
  expect(readApplication(folder)).not.toHaveProperty('rejectedAt');
  expect(trashed()).toEqual([]);
  expect(r.questions).toMatchObject([{ id: 't1', linked: true, letters: [{ kind: 'rejected' }] }]);
});

it('does not ask whether a letter is a refusal when the refusal is marked already', async () => {
  const folder = application('Perle', 'Operations Specialist');
  writeApplication(folder, { ...readApplication(folder)!, rejectedAt: '2026-11-30T12:00:00.000Z' });
  box.t1 = [{ id: 't1', ...receipt, subject: 'About Perle', text: 'Perle: thanks for your time' }];
  says.t1 = { application: 'Perle', letters: [{ kind: 'rejected', quote: 'not in the letter' }] };
  expect((await checkMail(root, deps)).questions).toEqual([]);
  // Unsure: kept as 'other', nothing moved in Gmail (pessimistic, P-5).
  expect(readApplication(folder)!.mail).toMatchObject([{ id: 't1', kind: 'other' }]);
  expect(trashed()).toEqual([]);
});

it('links a letter of Hirify by the application it names; a refusal of one that is no vacancy here is saved and moved to the trash', async () => {
  const folder = application('Acme', 'Project Manager');
  updateApplication(folder, (a) => void (a.urls = ['https://hirify.me/jobs/1-pm']));
  const hirify = [
    { applicationId: 11, company: 'Beta Labs', url: 'https://hirify.me/jobs/1-pm?utm_source=x', stage: 'Rejected', appliedAt: '2026-11-30T11:00:00.000Z' },
    { applicationId: 22, company: 'Beta Labs', url: 'https://hirify.me/jobs/2-pm', stage: 'Rejected', appliedAt: '2026-11-27T12:00:00.000Z' },
    { applicationId: 33, company: 'Beta Labs', url: 'https://hirify.me/jobs/3-pm', stage: 'Applied', appliedAt: '2026-11-27T12:00:00.000Z' },
    // Another vacancy of a company applied to here: may be one analysed from another page, so left alone.
    { applicationId: 44, company: 'Acme', url: 'https://hirify.me/jobs/4-pm', stage: 'Rejected', appliedAt: '2026-11-27T12:00:00.000Z' },
    // A name hidden, in Cyrillic, or of an analysis without a folder: kept too.
    { applicationId: 55, company: '', url: 'https://hirify.me/jobs/5-pm', stage: 'Rejected', appliedAt: '2026-11-27T12:00:00.000Z' },
    { applicationId: 66, company: 'Яндекс', url: 'https://hirify.me/jobs/6-pm', stage: 'Rejected', appliedAt: '2026-11-27T12:00:00.000Z' },
    { applicationId: 77, company: 'Gamma', companyHere: true, url: 'https://hirify.me/jobs/7-pm', stage: 'Rejected', appliedAt: '2026-11-27T12:00:00.000Z' },
  ];
  const letter = (id: string, n: number) => [{ id, from: 'Hirify <no-reply@hirify.me>', subject: `Отказ ${id}`, text: `Компания решила не продолжать. https://hirify.me/applications/${n}` }];
  box.a = letter('a', 11);
  box.b = letter('b', 22);
  box.c = letter('c', 33);
  box.d = letter('d', 44);
  box.e = letter('e', 55);
  box.f = letter('f', 66);
  box.g = letter('g', 77);
  const no = { kind: 'rejected' as const, quote: 'решила не продолжать' };
  says.a = { letters: [no] };
  says.b = { letters: [no] };
  says.c = { letters: [no] };
  says.d = { letters: [no] };
  says.e = { letters: [no] };
  says.f = { letters: [no] };
  says.g = { letters: [no] };
  const r = await checkMail(root, { ...deps, hirify });
  expect(readApplication(folder)).toMatchObject({ rejectedAt: '2026-12-01T10:00:00.000Z', mail: [{ id: 'a', kind: 'rejected' }] });
  expect(r.report.unlinked.map((l) => l.id)).toEqual(['b', 'c', 'd', 'e', 'f', 'g']);
  // Only the refusal of an application that Hirify says was refused, its text kept; journaled.
  expect(trashed().sort()).toEqual(['a', 'b']);
  expect(readLetter({ id: 'b' })).not.toBeNull();
  expect(readAudit().filter((e) => e.action === 'trash').map((e) => [e.letter?.id, e.ok, !!e.vacancy])).toEqual(expect.arrayContaining([['a', true, true], ['b', true, false]]));
  // Not moved again.
  calls = [];
  await checkMail(root, { ...deps, hirify });
  expect(trashed()).toEqual([]);
});

it('never links or moves a Hirify thread whose letters name two applications, nor a refusal whose quote is not in it', async () => {
  const folder = application('Acme', 'Project Manager');
  updateApplication(folder, (a) => void (a.urls = ['https://hirify.me/jobs/1-pm']));
  const hirify = [
    { applicationId: 11, company: 'Beta Labs', url: 'https://hirify.me/jobs/1-pm', stage: 'Rejected', appliedAt: '2026-11-30T11:00:00.000Z' },
    { applicationId: 22, company: 'Beta Labs', url: 'https://hirify.me/jobs/2-pm', stage: 'Rejected', appliedAt: '2026-11-27T12:00:00.000Z' },
  ];
  const from = 'Hirify <no-reply@hirify.me>';
  box.two = [
    { id: 'two1', from, subject: 'Отказ', text: 'Отказ. https://hirify.me/applications/11' },
    { id: 'two2', from, subject: 'Отказ', text: 'Отказ. https://hirify.me/applications/22' },
  ];
  says.two = { letters: [{ kind: 'rejected', quote: 'Отказ' }, { kind: 'rejected', quote: 'Отказ' }] };
  box.made = [{ id: 'made', from, subject: 'Новости', text: 'Подборка. https://hirify.me/applications/22' }];
  box.both = [{ id: 'both', from, subject: 'Статусы', text: 'Отказ: https://hirify.me/applications/11 и https://hirify.me/applications/22' }];
  says.both = { letters: [{ kind: 'rejected', quote: 'Отказ' }] };
  says.made = { letters: [{ kind: 'rejected', quote: 'not in the letter' }] };
  await checkMail(root, { ...deps, hirify });
  expect(readApplication(folder)!.mail).toBeUndefined();
  expect(trashed()).toEqual([]);
});

it('does not link a Hirify thread again to a vacancy the user said no to for it', async () => {
  const folder = application('Acme', 'Project Manager');
  updateApplication(folder, (a) => void (a.urls = ['https://hirify.me/jobs/1-pm']));
  const hirify = [{ applicationId: 11, company: 'Beta Labs', url: 'https://hirify.me/jobs/1-pm', stage: 'Viewed', appliedAt: '2026-11-30T11:00:00.000Z' }];
  box.t = [{ id: 't', from: 'Hirify <no-reply@hirify.me>', subject: 'Просмотрено', text: 'Ваш отклик просмотрен. https://hirify.me/applications/11' }];
  says.t = { letters: [{}] };
  await checkMail(root, { ...deps, hirify });
  expect(readApplication(folder)!.mail?.map((m) => m.id)).toEqual(['t']);
  await unlinkThread(root, folder, 't', deps);
  box.t.push({ id: 't2', from: 'Hirify <no-reply@hirify.me>', subject: 'Просмотрено', text: 'Снова. https://hirify.me/applications/11' });
  says.t = { letters: [{}, {}] };
  await checkMail(root, { ...deps, hirify });
  expect(readApplication(folder)!.mail ?? []).toEqual([]);
});

it("reads Hirify's bot in Telegram as letters: a refusal naming its application is linked, marked, and never goes to Gmail", async () => {
  const folder = application('Andersen', 'Project Manager');
  updateApplication(folder, (a) => void (a.urls = ['https://hirify.me/jobs/1500000-project-manager']));
  const text = 'Отказ по отклику на Project Manager\n\nUnfortunately, we are not able to invite you to the next stage at this time.\n\nОткрыть на сайте';
  const notice = { messageId: 30023876608, at: '2026-12-01T10:17:38.000Z', text, links: ['https://hirify.me/applications/56195'] };
  const asked: Date[] = [];
  const d: MailDeps = {
    ...deps,
    hirify: [{ applicationId: 56195, url: 'https://hirify.me/jobs/1500000-project-manager', company: 'Andersen', stage: 'rejected', appliedAt: '2026-11-30T11:00:00.000Z' }],
    telegram: async (since) => (asked.push(since), [notice]),
    ask: async (system, user) => {
      if (!user.includes('Hirify (Telegram')) return deps.ask(system, user, {});
      prompts.push(user);
      expect(user).toContain('hirify.me/applications/56195');
      return { costUsd: 0.01, result: { threads: [{ thread: 1, application: 0, sure: false, letters: [{ letter: 1, kind: 'rejected', sure: true, quote: 'not able to invite you' }] }] } as any };
    },
  };
  const r = await checkMail(root, d);
  expect(asked).toHaveLength(1);
  expect(r.report).toMatchObject({ read: 1, problems: [], linked: [{ company: 'Andersen', marked: true, letter: { id: 'tg-30023876608', kind: 'rejected', url: 'https://t.me/hirifyme_bot' } }] });
  const app = readApplication(folder)!;
  expect(app.rejectedAt).toBe('2026-12-01T10:17:38.000Z');
  expect(app.mail![0]!.trash).toBeUndefined();
  expect(readLetter(app.mail![0]!)!.text).toContain('not able to invite you');
  // Nothing of it in Gmail: neither the trash nor the label.
  expect(calls.filter((c) => c.tool !== 'search_threads')).toEqual([]);
  // Dealt with once.
  prompts = [];
  await checkMail(root, d);
  expect(prompts).toEqual([]);
});

it("keeps Telegram's own date: a broken Telegram does not hold Gmail's days back, one the model left out is read again", async () => {
  application('Perle', 'Operations Specialist');
  const state = () => readState();
  const r = await checkMail(root, { ...deps, telegram: async () => { throw new Error('bridge down'); } });
  expect(r.report.problems).toEqual([expect.stringContaining('bridge down')]);
  expect(state()).toMatchObject({ until: '2026-12-01T18:00:00.000Z' });
  expect(state().telegramUntil).toBeUndefined();
  // Left out of the model's answer: not dealt with, and Telegram's date stays.
  const notice = { messageId: 1, at: '2026-12-01T10:00:00.000Z', text: 'Отказ по отклику', links: ['https://hirify.me/applications/1'] };
  const since: Date[] = [];
  const d: MailDeps = { ...deps, telegram: async (s) => (since.push(s), [notice]), ask: async (system, user) => (user.includes('Hirify (Telegram') ? { costUsd: 0, result: { threads: [] } as any } : deps.ask(system, user, {})) };
  await checkMail(root, d);
  expect(state().telegramUntil).toBeUndefined();
  expect(since[0]!.toISOString()).toBe('2026-11-30T10:00:00.000Z');
});

// The vacancies' chats in Telegram (the user's decision, 2026-12-16): a recruiter wrote there that the vacancy was closed.
describe("the vacancies' chats in Telegram", () => {
  const closed = { id: 7, at: '2026-12-01T09:00:00.000Z', out: false, from: 'Ксения', text: 'Здравствуйте! К сожалению, вакансия уже закрыта(' };
  const thread = (chatId: number, username: string, messages: object[]) => ({ chatId, title: 'Ксения', chat: 'private' as const, username, messages }) as any;
  const judgeChat = (application: number): MailDeps["ask"] => async (system: string, user: string): Promise<any> => {
    if (!user.includes('(Telegram)')) return deps.ask(system, user, {});
    prompts.push(user);
    const n = user.split('=== THREAD ').length - 1;
    return { costUsd: 0.01, result: { threads: Array.from({ length: n }, (_, i) => ({ thread: i + 1, application, sure: false, work: true, offer: false, letters: [{ letter: 1, kind: 'rejected', sure: true, quote: 'вакансия уже закрыта', asks: false, meeting: '', deadline: false, held: false, cancelled: false }] })) } as any };
  };

  it('a chat of one vacancy: its message is linked without a question, marks the refusal, never goes to Gmail; dealt with once', async () => {
    const folder = application('Не указана', 'Руководитель AI-хаба');
    updateApplication(folder, (a) => void (a.telegram = { sent: [{ to: '@KseniyaRio19', chatId: 515, messageId: 1, at: '2026-11-30T11:00:00.000Z' }] }));
    const asked: { chats: object[]; usernames: string[] }[] = [];
    const mine = { id: 6, at: '2026-11-30T11:00:00.000Z', out: true, from: '', text: '📎 CV.pdf' };
    const d: MailDeps = { ...deps, chats: async (chats, usernames) => (asked.push({ chats, usernames }), [thread(515, 'KseniyaRio19', [mine, closed])]), ask: judgeChat(0) };
    const r = await checkMail(root, d);
    expect(asked).toEqual([{ chats: [{ chatId: 515, title: '@KseniyaRio19', chat: 'private' }], usernames: ['KseniyaRio19'] }]);
    expect(prompts.join('\n')).not.toContain('CV.pdf'); // only the other side's messages
    expect(r.questions).toEqual([]);
    expect(r.report).toMatchObject({ problems: [], linked: [{ marked: true, letter: { id: 'tg-c515-7', kind: 'rejected', url: 'https://t.me/KseniyaRio19' } }] });
    const app = readApplication(folder)!;
    expect(app.rejectedAt).toBe('2026-12-01T09:00:00.000Z');
    expect(readLetter(app.mail![0]!)!.text).toContain('вакансия уже закрыта');
    expect(calls.filter((c) => c.tool !== 'search_threads')).toEqual([]);
    prompts = [];
    await checkMail(root, d);
    expect(prompts).toEqual([]);
  });

  it('a recruiter of several vacancies: never linked by itself, the model\'s choice is asked about', async () => {
    const a = application('Acme', 'Project Manager');
    const b = application('Beta', 'Program Manager');
    for (const f of [a, b]) updateApplication(f, (x) => void (x.telegram = { contacts: ['KseniyaRio19'] }));
    const d: MailDeps = { ...deps, chats: async () => [thread(515, 'KseniyaRio19', [closed])], ask: judgeChat(2) };
    const r = await checkMail(root, d);
    expect(r.questions).toMatchObject([{ id: 'tg-c515-7', linked: false, company: 'Beta' }]);
    expect(readApplication(b)!.rejectedAt).toBeUndefined();
    expect(readApplication(b)!.mail).toBeUndefined();
    // Never weighed again by the next check: only the answer decides.
    expect((await checkMail(root, d)).questions).toMatchObject([{ id: 'tg-c515-7' }]);
    // A no: kept, to be linked by hand (Gmail's search does not find it).
    await answerMail(root, 'tg-c515-7', false, d);
    expect(readState().unlinked).toMatchObject([{ id: 'tg-c515-7', kind: 'rejected' }]);
  });

  it('a message of a recruiter of several the model chose none for: kept and listed when about work, else left', async () => {
    for (const f of [application('Acme', 'Project Manager'), application('Beta', 'Program Manager')]) updateApplication(f, (x) => void (x.telegram = { contacts: ['KseniyaRio19'] }));
    const chatter = { ...closed, id: 8, text: 'С Новым годом!' };
    const ask: MailDeps['ask'] = async (system, user): Promise<any> => {
      if (!user.includes('(Telegram)')) return deps.ask(system, user, {});
      return { costUsd: 0, result: { threads: [1, 2].map((thread) => ({ thread, application: 0, sure: false, work: thread === 1, offer: false, letters: [] })) } };
    };
    const r = await checkMail(root, { ...deps, chats: async () => [thread(515, 'KseniyaRio19', [closed, chatter])], ask });
    expect(r.questions).toEqual([]);
    expect(r.report.unlinked).toMatchObject([{ id: 'tg-c515-7' }]);
    expect(readState().unlinked).toMatchObject([{ id: 'tg-c515-7' }]);
  });

  it('a chat taken away from its only vacancy is asked about, never linked again', async () => {
    const folder = application('Acme', 'Project Manager');
    updateApplication(folder, (x) => void (x.telegram = { contacts: ['KseniyaRio19'] }));
    changeState((s) => void (s.refused = ['tg-c515 s-Acme-Project Manager']));
    const r = await checkMail(root, { ...deps, chats: async () => [thread(515, 'KseniyaRio19', [closed])], ask: judgeChat(1) });
    expect(r.questions).toMatchObject([{ id: 'tg-c515-7', linked: false }]);
    expect(readApplication(folder)!.rejectedAt).toBeUndefined();
  });

  it('reads only the chats of open vacancies; a closed one still makes a shared chat a question', async () => {
    const a = application('Acme', 'Project Manager');
    const b = application('Beta', 'Program Manager');
    updateApplication(a, (x) => void ((x.telegram = { contacts: ['Closed1'] }), (x.rejectedAt = '2026-11-30T12:00:00.000Z')));
    updateApplication(b, (x) => void (x.telegram = { contacts: ['KseniyaRio19'] }));
    const asked: string[][] = [];
    await checkMail(root, { ...deps, chats: async (_c, usernames) => (asked.push(usernames), []) });
    expect(asked).toEqual([['KseniyaRio19']]);
  });

  it('Telegram not set up: nothing read, no problem', async () => {
    const folder = application('Acme', 'Project Manager');
    updateApplication(folder, (x) => void (x.telegram = { contacts: ['KseniyaRio19'] }));
    const r = await checkMail(root, { ...deps, chats: async () => null });
    expect(r.report.problems).toEqual([]);
  });
});

describe('offerOf: a letter offering a job, for the queue', () => {
  const l = (id: string, from: string, sent = false) => ({ id, threadId: 't1', url: '', date: '2026-12-07T14:57:44Z', from, to: [], subject: 'PM – Remote', text: `text ${id}`, attachments: [], sent });
  it('answers the newest letter of a person, never the user nor a no-reply address', () => {
    const o = offerOf([l('a', 'rec@agency.com'), l('b', 'me@gmail.com', true)], ['me@gmail.com']);
    expect(o).toMatchObject({ threadId: 't1', messageId: 'a', from: 'rec@agency.com', url: 'https://mail.google.com/mail/#all/t1' }); // the link's mailbox only from the letters' own links
    expect(o!.text).toMatch(/^From: rec@agency\.com\n/);
    expect(o!.text).not.toContain('me@gmail.com'); // the user's own letters: their address is no contact to answer
    expect(offerOf([l('a', 'no-reply@jobs.com')], [])).toBeNull();
    expect(offerOf([l('a', 'me@gmail.com')], ['me@gmail.com'])).toBeNull();
    // Before any application's letter names the mailbox: the letters' own links do.
    const linked = { ...l('a', 'rec@agency.com'), url: 'https://mail.google.com/mail/?authuser=jane.doe%40company.pt#all/x' };
    expect(offerOf([linked], [])!.url).toBe('https://mail.google.com/mail/?authuser=jane.doe%40company.pt#all/t1'); // the dots kept
    // Letters whose links name no mailbox: the one the mail check keeps.
    expect(offerOf([l('a', 'rec@agency.com')], [], 'jane.doe@company.pt')!.url).toBe('https://mail.google.com/mail/?authuser=jane.doe%40company.pt#all/t1');
  });
});

it('puts a letter offering a job, about no application, into the queue once; one about an application never', async () => {
  application('Perle', 'Operations Specialist');
  box.o = [{ id: 'o', from: 'rec@agency.com', subject: 'Project Manager – Remote', text: 'For our client we look for a PM. Interested?' }];
  says.o = { work: true, offer: true, letters: [{}] } as any;
  box.p = [{ id: 'p', from: 'anna@perle.com', subject: 'Perle: next step', text: 'Perle would like to talk' }];
  says.p = { application: 'Perle', work: true, offer: true, letters: [{}] } as any;
  const r = await checkMail(root, { ...deps, ask: withWork(deps.ask) });
  expect(r.report.offers?.map((o) => o.id)).toEqual(['o']);
  expect(mailOffers().map((o) => [o.threadId, o.from])).toEqual([['o', 'rec@agency.com']]);
  decideOffer('o');
  expect(mailOffers()).toEqual([]);
});

it('keeps the mailbox of Gmail\'s links only', async () => {
  const folder = application('Perle', 'Operations Specialist');
  writeApplication(folder, { ...readApplication(folder)!, urls: ['https://docs.google.com/forms/d/x?authuser=other%40x.com', 'https://mail.google.com/mail/?authuser=jane.doe%40company.pt#all/1a2510457c2aee30'] });
  box.o = [{ id: 'o', from: 'rec@agency.com', subject: 'Project Manager – Remote', text: 'For our client we look for a PM.' }];
  says.o = { work: true, offer: true, letters: [{}] } as any;
  await checkMail(root, { ...deps, ask: withWork(deps.ask) });
  expect(readState().mailbox).toBe('jane.doe@company.pt');
  expect(mailOffers()).toHaveLength(1);
});

it('the addresses of the master resumes are the user\'s: kept, and taken out of a vacancy\'s addresses', async () => {
  const folder = application('Perle', 'Operations Specialist');
  writeApplication(folder, { ...readApplication(folder)!, emails: [{ address: 'anna@perle.com', source: 'letter' }, { address: 'me@mydomain.dev', source: 'letter' }] });
  await checkMail(root, { ...deps, addresses: ['me@mydomain.dev'] });
  expect(readState().addresses).toEqual(['me@mydomain.dev']);
  expect(readApplication(folder)!.emails!.map((e) => e.address)).toEqual(['anna@perle.com']);
  await checkMail(root, { ...deps, addresses: [] }); // a resume not read keeps those known
  expect(readState().addresses).toEqual(['me@mydomain.dev']);
});

it('ownOf: the mailbox kept, and the account every link names', () => {
  changeState((s) => void (s.mailbox = 'jane.doe@company.pt'));
  expect(ownOf(['https://docs.google.com/forms/d/x?authuser=me.other%40gmail.com', 'https://mail.google.com/mail/?authuser=me%40gmail.com#all/x'])).toEqual(['janedoe@company.pt', 'meother@gmail.com', 'me@gmail.com']);
});

it('reads letters saved before once more from their texts, for whether they wait for the user and the interview\'s time', async () => {
  const perle = application('Perle', 'Lead');
  box.t1 = [{ id: 't1', from: 'anna@perle.com', subject: 'Interview', text: 'Your interview is on Dec 9 at 11:15.' }];
  says.t1 = { letters: [{ kind: 'interview', quote: 'Your interview is on Dec 9', asks: undefined } as any] };
  await linkThread(root, perle, 't1', deps); // judged as before the facts were asked
  expect(readApplication(perle)!.mail![0]!.asks).toBeUndefined();
  factPrompts = [];
  oldFacts = { 0: { meeting: '2026-12-09T11:15:00+00:00' } };
  calls = [];
  const r = await checkMail(root, deps);
  expect(factPrompts).toHaveLength(1);
  expect(factPrompts[0]).toContain('Your interview is on Dec 9');
  expect(calls.filter((c) => c.tool === 'get_thread')).toEqual([]); // never read from Gmail
  expect(r.report.problems).toEqual([]);
  expect(readApplication(perle)!.mail![0]).toMatchObject({ asks: false, meeting: { at: '2026-12-09T11:15:00+00:00' } });
  // Once.
  factPrompts = [];
  await checkMail(root, deps);
  expect(factPrompts).toEqual([]);
  // Switched on by hand: only its step is read, the rest stays as it was; once too.
  updateApplication(perle, (a) => void (a.mail![0]!.asks = true));
  oldFacts = { 0: { asks: true, step: 'confirm the time', meeting: '2026-12-10' } };
  await checkMail(root, deps);
  await checkMail(root, deps);
  expect(factPrompts).toHaveLength(1);
  expect(readApplication(perle)!.mail![0]).toMatchObject({ asks: true, step: 'confirm the time', meeting: { at: '2026-12-09T11:15:00+00:00' } });
  oldFacts = {};
});

it('keeps of the model only a time that is one', () => {
  const f = (meeting: string, more = {}) => letterFacts({ asks: false, meeting, deadline: false, held: false, ...more }, '2026-12-08T10:00:00Z');
  expect(f('to be confirmed')).toEqual({ asks: false });
  expect(f('2026-12-09')).toEqual({ asks: false, meeting: { at: '2026-12-09' } });
  expect(f('2026-12-09T11:15:00+00:00', { deadline: true })).toEqual({ asks: false, meeting: { at: '2026-12-09T11:15:00+00:00', by: true } });
  expect(f('soon', { held: true })).toEqual({ asks: false, meeting: { at: '', held: true } });
  // Held, with a time after the letter: one held and the next in one letter, to be checked by hand; and the model's own doubt.
  expect(f('2026-12-15T14:00:00Z', { held: true })).toEqual({ asks: false, meeting: { at: '2026-12-15T14:00:00Z', held: true, unsure: true } });
  // Done, with a last day after the letter: maybe the next step's, checked by hand.
  expect(f('2026-12-15', { held: true, deadline: true })).toEqual({ asks: false, meeting: { at: '2026-12-15', by: true, held: true, unsure: true } });
  expect(f('2026-12-09', { cancelled: true, unsure: true })).toEqual({ asks: false, meeting: { at: '2026-12-09', cancelled: true, unsure: true } });
});


it("finds a Hirify letter's vacancy by its page only when the page names one vacancy, never by a list's", async () => {
  const { hirifyOf } = await import('./mail-judge.ts');
  const letters = [{ id: 'h', threadId: 't', url: '', date: '', from: 'Hirify <no-reply@hirify.me>', to: [], subject: 'Отказ', text: 'Отказ. https://hirify.me/applications/11', attachments: [], sent: false }];
  const ref = (url: string) => ({ folder: 'f', app: { sessionIds: [], urls: [url] } }) as never;
  const find = (url: string) => hirifyOf(letters, [{ applicationId: 11, company: 'Acme', url, stage: 'Rejected', appliedAt: '' }])?.ref([ref(url)]);
  expect(find('https://acme.com/careers/pm')).toBeDefined();
  expect(find('https://acme.com/careers')).toBeUndefined();
});

it('asks about an unsure second invitation only when it would reopen the vacancy', async () => {
  const folder = application('Bain', 'Consultant');
  const at = '2026-11-01T10:00:00.000Z';
  updateApplication(folder, (a) => void Object.assign(a, { interviewAt: at }));
  box.t1 = [{ id: 't1', from: 'x@bain.com', subject: 'Update', text: 'Bain would like to talk again' }];
  says.t1 = { application: 'Bain', letters: [{ kind: 'interview', quote: 'not in the letter' }] };
  expect((await checkMail(root, deps)).questions).toEqual([]);
  updateApplication(folder, (a) => void Object.assign(a, { rejectedAt: '2026-11-02T10:00:00.000Z' }));
  box.t2 = [{ id: 't2', from: 'x@bain.com', subject: 'Update 2', text: 'Bain would like to talk again' }];
  says.t2 = { application: 'Bain', letters: [{ kind: 'interview', quote: 'not in the letter' }] };
  expect((await checkMail(root, deps)).questions).toHaveLength(1);
  // Closed by an outcome of the user's own.
  updateApplication(folder, (a) => void (delete a.rejectedAt, (a.outcome = { kind: 'withdrawn', at: '2026-11-02T10:00:00.000Z' })));
  box.t3 = [{ id: 't3', from: 'x@bain.com', subject: 'Update 3', text: 'Bain would like to talk again' }];
  says.t3 = says.t2;
  expect((await checkMail(root, deps)).questions).toHaveLength(2);
});

it('two applications to one vacancy (posted again): a letter that fits both is asked about, one naming only the new position is its own', async () => {
  const { choose } = await import('./mail-judge.ts');
  const ref = (title: string, appliedAt: string) => ({ folder: title, app: { company: 'Northwind Labs', title, position: title, urls: [], sessionIds: [title], cvFile: '', createdAt: '', status: 'applied', appliedAt } }) as never;
  const old = ref('AI Engagement/Consultant Lead', '2026-11-27T15:14:29.976Z');
  const again = ref('AI Engagement Lead', '2027-01-01T20:30:00.000Z');
  const known = { contacts: new Map(), words: new Map(), own: [], refused: () => false } as never;
  const letter = (text: string) => [{ id: 'l', threadId: 't', url: '', date: '2027-01-04T10:00:00.000Z', from: 'Jobs <jobs@northwindlabs.com>', to: [], subject: 'Your application', text, attachments: [], sent: false }] as never;
  for (const chosen of [old, again]) expect(choose(letter('Thank you for applying to Northwind Labs.'), chosen, true, [again, old], known)).toMatchObject({ ref: chosen, certain: false });
  expect(choose(letter('Northwind Labs: your application for AI Engagement Lead.'), again, true, [again, old], known)).toMatchObject({ ref: again, certain: true });
});

it('Hirify: what it says of a sending before the new application was begun is of the one sent', async () => {
  const { sentThere } = await import('./mail-judge.ts');
  const url = 'https://hirify.me/jobs/7-pm';
  const ref = (id: string, createdAt: string, again?: true) => ({ folder: id, app: { company: 'Acme', title: 'PM', position: 'PM', urls: [url], sessionIds: [id], cvFile: '', createdAt, status: 'applied', again } }) as never;
  const [sent, anew] = [ref('S1', '2026-11-27T10:00:00.000Z'), ref('S2', '2027-01-01T10:00:00.000Z', true)];
  const of = (appliedAt: string, apps = [anew, sent]) => sentThere(apps, { applicationId: 1, url, company: 'Acme', stage: '', appliedAt, sessionIds: ['S1', 'S2'] });
  expect(of('2026-11-27T11:00:00+02:00')).toBe(sent);
  expect(of('2027-01-01T12:00:00.000Z')).toBe(anew);
  expect(of('2026-11-27T11:00:00.000Z', [anew])).toBeUndefined();
});
