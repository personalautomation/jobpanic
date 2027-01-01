import { expect, it } from 'vitest';
import type { MailKind, MailRef } from '../../shared/mail.ts';
import type { Application } from './companion.ts';
import { type Analysis, foundBy, funnel, isDecided, shares, vacancies, workByDay } from './dashboard.ts';
import { meetingsOf, nextMeeting } from './meetings.ts';
import { isEmptyTab } from './empty-tab.ts';
import { stepDetail } from './stage.ts';

const at = (day: number, hour = 10) => new Date(Date.UTC(2026, 10, day, hour)).toISOString();
const now = Date.parse(at(20));
const yes = { answer: 'yes', confidence: 90, justification: '', quotes: [] };
const no = { ...yes, answer: 'no' };

const analysis = (id: string, company = 'Acme', more: Partial<Analysis> = {}, answers = {}): Analysis => ({
  id, url: `https://jobs.com/${id}`, createdAt: at(1), template: 'standard',
  result: { vacancy: { title: 'PM', company, location: 'Lisbon' }, answers: { q1: yes, q2: yes, q3: yes, q4: no, q5: no, q6: no, q7: no, ...answers } } as any,
  ...more,
});
const app = (more: Partial<Application> = {}): Application => ({
  folder: 'C:\\f', createdAt: at(2), company: 'Acme', title: 'PM', cvFile: 'CV_PMO_x_.docx', sessionIds: ['s1'], status: 'applied', appliedAt: at(3), ...more,
});
const letter = (kind: MailKind, day: number, from = 'Anna <anna@acme.com>'): MailRef => ({
  id: `l${day}`, threadId: 't', url: 'https://mail.google.com/mail/?authuser=my.name@gmail.com#all/x', date: at(day), from, subject: '', kind, file: '',
});
const me = 'Me <myname@gmail.com>';
const one = (a: Partial<Application>, more: object = {}) => vacancies({ applications: [app(a)], analyses: [analysis('s1')], notes: {}, ...more }, now)[0]!;

it('joins analyses to their application by id and address, and repeats of one address to each other', () => {
  const list = vacancies({
    applications: [app({ urls: ['https://jobs.com/x?utm_source=a'] })],
    analyses: [
      analysis('s1'), analysis('s2', 'Other', { url: 'https://jobs.com/x' }),
      analysis('r1', 'Beta', { url: 'https://b.com/1', createdAt: at(4) }), analysis('r2', 'Beta GmbH', { url: 'https://b.com/1', createdAt: at(5) }),
      // One address of two companies (a page of saved jobs): none may be hidden.
      analysis('r3', 'Gamma', { url: 'https://b.com/1' }),
    ],
    notes: { r1: [{ id: 'n', at: at(6), text: 'old analysis' }], s2: [{ id: 'm', at: at(6), text: 'before the folder' }] },
  }, now);
  expect(list.map((v) => [v.id, v.company, v.phase, v.note?.text])).toEqual([
    ['s1', 'Acme', 'sent', 'before the folder'], ['r2', 'Beta GmbH', 'fits', 'old analysis'], ['r3', 'Gamma', 'fits', undefined],
  ]);
});

it("joins nothing by a list's address: a folder's or another analysis's", () => {
  const list = vacancies({
    applications: [app({ sessionIds: ['s1'], urls: ['https://acme.com/careers'] })],
    analyses: [analysis('s1'), analysis('l1', 'Acme', { url: 'https://acme.com/careers', createdAt: at(4) }), analysis('l2', 'Acme', { url: 'https://acme.com/careers', createdAt: at(5) })],
    notes: {},
  }, now);
  expect(list.map((v) => v.id).sort()).toEqual(['l1', 'l2', 's1']);
});

it('says how far a vacancy is, and what can be done', () => {
  expect(one({})).toMatchObject({ phase: 'sent', todo: undefined, waitingDays: 17, answered: false, template: 'pmo', last: { what: 'applied' } });
  expect(one({ appliedAt: at(14) })).toMatchObject({ phase: 'sent', waitingDays: 6 });
  expect(one({ appliedAt: at(14) }).todo).toBeUndefined();
  expect(one({ status: 'ready', appliedAt: undefined, readyAt: at(4) })).toMatchObject({ phase: 'draft', todo: 'draft', sent: false, last: { what: 'ready' } });
  expect(one({ mail: [letter('received', 18, 'no-reply@ats.com')] })).toMatchObject({ phase: 'sent', received: true, answered: false, waitingDays: 2 });
  expect(one({ mail: [letter('rejected', 18)], rejectedAt: at(18) })).toMatchObject({ resolution: 'rejected', answered: true, last: { what: 'rejected', mine: false } });
  expect(one({ rejectedAt: at(18) })).not.toHaveProperty('todo', 'quiet');
  // Refused, then invited after all.
  expect(one({ rejectedAt: at(10), interviewAt: at(18) })).toMatchObject({ phase: 'interview', waitingDays: 2 });
  const loose = (answers: object) => vacancies({ applications: [], analyses: [analysis('s1', 'A', {}, answers)], notes: {} }, now)[0]!;
  expect(loose({})).toMatchObject({ phase: 'fits', todo: 'fits' });
  expect(loose({ q2: no, q4: yes })).toMatchObject({ phase: 'unfit', failed: ['q2'], focus: ['q4'] });
});

it('counts an application as sent by its letters, and never asks to mark it', () => {
  const ready = { status: 'ready', appliedAt: undefined } as const;
  expect(one({ ...ready, mail: [letter('rejected', 18)], rejectedAt: at(18) })).toMatchObject({ resolution: 'rejected', sent: true, answered: true, todo: undefined });
  expect(one({ ...ready, mail: [letter('other', 5, me), letter('other', 6), letter('other', 7, me)] })).toMatchObject({ phase: 'talk', sent: true, todo: 'quiet', waitingDays: 13 });
  expect(one({ ...ready, mail: [letter('received', 5, 'no-reply@ats.com')] })).toMatchObject({ phase: 'sent', todo: undefined });
  // Somebody wrote first.
  expect(one({ ...ready, mail: [letter('other', 6)] })).toMatchObject({ phase: 'talk', sent: false, todo: 'reply' });
});

it('asks for an answer only to a person, until the user writes a letter or a note', () => {
  expect(one({ mail: [letter('other', 5)] })).toMatchObject({ phase: 'talk', todo: 'reply', waitingDays: undefined });
  expect(one({ mail: [letter('other', 5), letter('other', 19, me)] })).toMatchObject({ phase: 'talk', todo: undefined, waitingDays: 1, last: { mine: true } });
  expect(one({ mail: [letter('other', 5, me)] })).toMatchObject({ phase: 'sent', answered: false });
  expect(one({ mail: [letter('other', 5, 'noreply@ats.com')] }).phase).toBe('sent');
  const mail = [letter('other', 19)];
  expect(one({ mail, notes: [{ id: 'n', at: at(18), text: 'x' }] }).todo).toBe('reply');
  expect(one({ mail, notes: [{ id: 'n', at: at(19, 12), text: 'called back' }] }).todo).toBeUndefined();
});

it('shows an application added by hand, without an analysis', () => {
  const [v] = vacancies({ applications: [app({ sessionIds: ['manual-1'], manual: 'manual-1', cvFile: '', urls: ['https://www.acme.com/jobs'] })], analyses: [], notes: {} }, now);
  expect(v).toMatchObject({ id: 'manual-1', company: 'Acme', phase: 'sent', manual: true, site: 'acme.com', template: undefined, failed: [], focus: [] });
});

it('counts the other applications to the company, the days and the shares', () => {
  const list = vacancies({
    applications: [app(), app({ folder: 'b', company: 'Acme Ltd', sessionIds: ['s2'], interviewAt: at(9), cvFile: 'CV.docx' }), app({ folder: 'c', sessionIds: ['s3'], status: 'ready', appliedAt: undefined })],
    analyses: [analysis('s1')], notes: {},
  }, now);
  expect(list.map((v) => v.sameCompany)).toEqual([1, 1, 2]);
  expect(shares(list, (v) => [String(v.template)])).toEqual([
    { key: 'pmo', sent: 1, contact: 0, interview: 0, rejected: 0 },
    { key: 'standard', sent: 1, contact: 1, interview: 1, rejected: 0 },
  ]);
  const days = workByDay([...list, { sent: false, appliedAt: at(4), phase: 'fits', failed: [], keys: [] }], {}, [at(2), at(4, 9), at(4, 11)], 3, new Date(at(4)));
  expect(days.map((d) => d.came)).toEqual([1, 0, 2]);
  expect(days.map((d) => d.sent)).toEqual([0, 2, 0]);
  // Decided without applying: an outcome (the earliest decision counts), the model's "not mine at all", a page never analysed (once per click).
  const no = { sent: false, phase: 'unfit' as const, failed: ['q1' as const], analysedAt: at(3), keys: ['k1'] };
  const other = workByDay([no, { ...no, failed: [], analysedAt: at(4), userOutcome: { kind: 'notMine' as const, at: at(4) }, keys: ['k2'] }, { ...no, userOutcome: { kind: 'offer' as const, at: at(4) }, keys: ['k3'] }],
    { k2: { kind: 'notMine', at: at(4) }, 'hirify.me/jobs/1': { kind: 'notMine', at: at(4) }, x: { kind: 'notMine', at: at(2) }, y: { kind: 'notMine', at: at(2) } }, [], 3, new Date(at(4)));
  expect(other.map((d) => d.other)).toEqual([1, 2, 1]);
  expect(other.map((d) => d.loose)).toEqual([1, 0, 0]); // no vacancies: a click on the day cannot show them
});

/** How many stopped at each step of the funnel, by how. */
const stops = (list: ReturnType<typeof vacancies>) => funnel(list).map((s) => {
  const out: Record<string, number> = {};
  for (const v of list.filter(s.stopped)) if (v.resolution) out[v.resolution] = (out[v.resolution] ?? 0) + 1;
  return [s.count, out];
});

it('draws the funnel: a refusal counts at the step it stopped at, an interview once held', () => {
  const list = vacancies({
    applications: [
      app(), // sent, no answer
      app({ folder: 'b', sessionIds: ['s2'], rejectedAt: at(5) }), // refused after the application
      app({ folder: 'c', sessionIds: ['s3'], interviewAt: at(5), rejectedAt: at(6) }), // refused after the interview
      app({ folder: 'd', sessionIds: ['s4'], interviewAt: at(5) }),
      app({ folder: 'e', sessionIds: ['s5'], rejectedAt: at(5), interviewAt: at(6) }), // invited after a refusal: still on
      app({ folder: 'f', sessionIds: ['s6'], status: 'ready', appliedAt: undefined }), // not sent
    ],
    analyses: [], notes: {},
  }, now);
  expect(stops(list)).toEqual([[5, { rejected: 1 }], [3, {}], [3, { rejected: 1 }]]);
  // A refusal a person signed is an answer, not a conversation; a word of theirs before it is one.
  const letter = (id: string, kind: string, day: number) => ({ id, threadId: id, kind, from: 'Ann Lee <ann@acme.com>', url: '', date: at(day), subject: '' });
  const refused = (...mail: object[]) => vacancies({ applications: [app({ rejectedAt: at(6), mail: mail as never })], analyses: [], notes: {} }, now)[0]!;
  expect(refused(letter('m1', 'rejected', 6))).toMatchObject({ phase: 'sent', answered: true });
  expect(refused(letter('m1', 'other', 5), letter('m2', 'rejected', 6))).toMatchObject({ phase: 'talk', answered: true });
  // Each round a step of its own.
  const more = vacancies({ applications: [app({ interviewAt: at(5) }), app({ folder: 'b', sessionIds: ['s2'], interviewAt: at(5), rejectedAt: at(9) })], analyses: [], notes: {}, rounds: { s2: 3 } }, now);
  expect(stops(more).slice(2)).toEqual([[2, {}], [1, {}], [1, { rejected: 1 }]]);
  expect(funnel(more).slice(2).map((s) => s.round)).toEqual([1, 2, 3]);
  // What a click on a step shows is what it counts.
  for (const s of funnel(more)) expect(more.filter(s.reached)).toHaveLength(s.count);
});

it('knows an empty tab, but not one on its way to a page', () => {
  for (const url of ['', 'about:blank', 'chrome://newtab/', 'chrome://new-tab-page/', 'edge://newtab/', 'chrome://new-tab-page-third-party/']) expect(isEmptyTab({ url })).toBe(true);
  for (const url of ['https://a.com', 'chrome://extensions/', 'http://newtab/', 'chrome://newtab.com/', 'about:blank#x']) expect(isEmptyTab({ url })).toBe(false);
  expect(isEmptyTab({ url: 'chrome://newtab/', pendingUrl: 'https://mail.google.com/' })).toBe(false);
  expect(isEmptyTab({ url: '', pendingUrl: 'chrome://newtab/' })).toBe(true);
});

it('costs a vacancy as History does: the whole application, else its analyses; unknown when any part is', () => {
  const row = (id: string, costUsd: number | null, more = {}) => ({ id, costUsd, ...more });
  // Every analysis the application lists, also one the browser has not.
  const whole = one({ sessionIds: ['s1', 's2'] }, { costs: [row('s1', 0.1), row('s2', 0.25, { approx: true })] });
  expect(whole).toMatchObject({ costApprox: true, application: true, folder: true, marked: true });
  expect(whole.costUsd).toBeCloseTo(0.35);
  expect(one({ sessionIds: ['s1', 'gone'] }, { costs: [row('s1', 0.1)] }).costUsd).toBeNull();
  const loose = (costs: object[]) => vacancies({ applications: [], analyses: [analysis('a1', 'X', { url: 'https://jobs.com/z' }), analysis('a2', 'X', { url: 'https://jobs.com/z' })], notes: {}, costs } as any, now)[0]!;
  expect(loose([row('a1', 0.1), row('a2', 0.05)]).costUsd).toBeCloseTo(0.15);
  expect(loose([row('a1', 0.1)])).toMatchObject({ costUsd: null, application: false, folder: false });
  expect(vacancies({ applications: [app({ sessionIds: ['manual-1'], manual: 'manual-1' })], analyses: [], notes: {}, costs: [] }, now)[0]!.costUsd).toBe(0);
});

it('ends one that is only sent after a month of silence, until something comes; reminds only where there is somebody to remind', () => {
  const later = (a: Partial<Application>, day: number) => vacancies({ applications: [app(a)], analyses: [analysis('s1')], notes: {} }, Date.parse(at(day)))[0]!;
  expect(later({}, 33)).toMatchObject({ resolution: undefined, turn: 'them', waitingDays: 30, todo: undefined });
  expect(later({}, 34)).toMatchObject({ phase: 'sent', resolution: 'silent', waitingDays: undefined, todo: undefined, answered: false });
  // A letter, a person who wrote, "Ждём их" by hand: still going on.
  expect(later({ mail: [letter('received', 10, 'no-reply@ats.com')] }, 34)).toMatchObject({ resolution: undefined, waitingDays: 24 });
  expect(later({ mail: [letter('other', 2, me), letter('other', 3), letter('other', 4, me)] }, 40)).toMatchObject({ phase: 'talk', resolution: undefined, todo: 'quiet' });
  expect(later({ turn: { kind: 'them', at: at(5) } }, 40)).toMatchObject({ resolution: undefined, turnByHand: true });
  expect(later({ rejectedAt: at(39) }, 40)).toMatchObject({ resolution: 'rejected' });
  expect(one({ telegram: { contacts: ['anna'] } }).todo).toBe('quiet');
  // Named in the vacancy's text; unlinked by hand.
  const named = { analyses: [analysis('s1', 'Acme', { telegram: ['Anna_HR'] })] };
  expect(one({}, named).todo).toBe('quiet');
  expect(one({ telegram: { removed: ['anna_hr'] } }, named).todo).toBeUndefined();
  // A refusal misread and its mark taken back: a person wrote.
  expect(later({ mail: [{ ...letter('rejected', 5), asks: false }] }, 50)).toMatchObject({ phase: 'talk', resolution: undefined, todo: 'quiet' });
  expect(stops([later({}, 40)])[0]).toEqual([1, { silent: 1 }]);
});

const mark = (kind: string, at = '', ...keys: string[]) => ({ outcomes: Object.fromEntries((keys.length ? keys : ['s1']).map((k) => [k, { kind, at }])) });

it('shows the user\'s outcome, with nothing to do, unless it was sent after it; each outcome counts as decided', () => {
  const loose = (marks: object) => vacancies({ applications: [], analyses: [analysis('s1')], notes: {}, ...marks }, now)[0]!;
  for (const kind of ['duplicate', 'notMine', 'gone', 'broken']) {
    expect(loose(mark(kind))).toMatchObject({ phase: 'fits', resolution: kind, todo: undefined });
    expect(isDecided(loose(mark(kind)))).toBe(true);
    expect(one({ status: 'ready', appliedAt: undefined }, mark(kind))).toMatchObject({ phase: 'draft', resolution: kind, todo: undefined });
    // Sent after it: in progress again; set after the sending, it holds.
    expect(one({}, mark(kind))).toMatchObject({ phase: 'sent', resolution: undefined, turn: 'them' });
    expect(one({}, mark(kind, at(5)))).toMatchObject({ phase: 'sent', resolution: kind, todo: undefined, waitingDays: undefined });
  }
  // By an address or an analysis's id: a repeat found by its text has another address.
  expect(loose(mark('duplicate', '', 'https://jobs.com/s1'))).toMatchObject({ resolution: 'duplicate' });
  expect(isDecided(loose({}))).toBe(false);
  expect(isDecided(one({}))).toBe(true);
  expect(isDecided(one({ status: 'ready', appliedAt: undefined }))).toBe(false);
  // The model's "not mine at all" needs no answer; another failed filter does.
  const failing = (q: string) => vacancies({ applications: [], analyses: [analysis('s1', 'Acme', {}, { [q]: no })], notes: {} }, now)[0]!;
  expect(failing('q1')).toMatchObject({ phase: 'unfit' });
  expect(isDecided(failing('q1'))).toBe(true);
  expect(failing('q2')).toMatchObject({ phase: 'unfit' });
  expect(isDecided(failing('q2'))).toBe(false);
});

it('keeps no outcome of another vacancy by the address of an analysis kept apart (a collision of ids)', () => {
  const on = (apart: boolean) => vacancies({ applications: [], analyses: [analysis('s2', 'Acme', { url: 'https://jobs.com/s1', ...(apart && { apart }) })], notes: {}, ...mark('duplicate', '', 'https://jobs.com/s1') } as any, now)[0]!;
  expect(on(false)).toMatchObject({ resolution: 'duplicate' });
  expect(on(true)).toMatchObject({ resolution: undefined });
});

it('keeps one outcome, the newest; an interview after it reopens it, but an offer', () => {
  expect(one({ rejectedAt: at(10) }, mark('withdrawn', at(12)))).toMatchObject({ resolution: 'withdrawn' });
  expect(one({ rejectedAt: at(12) }, mark('gone', at(10)))).toMatchObject({ resolution: 'rejected' });
  expect(one({ interviewAt: at(8), rejectedAt: at(10) })).toMatchObject({ phase: 'interview', rounds: 1, resolution: 'rejected', todo: undefined });
  expect(one({ interviewAt: at(12) }, mark('withdrawn', at(10)))).toMatchObject({ resolution: undefined });
  expect(one({ interviewAt: at(8) }, { ...mark('offer', at(12)), rounds: { s1: 3 } })).toMatchObject({ phase: 'interview', rounds: 3, resolution: 'offer' });
  expect(one({ interviewAt: at(14) }, mark('offer', at(12)))).toMatchObject({ resolution: 'offer' });
  // Kept in the folder, or in the browser (set while the companion was off): the newer wins; the rounds of either.
  expect(one({ interviewAt: at(8), outcome: { kind: 'offer', at: at(12) }, interviewRounds: 2 })).toMatchObject({ resolution: 'offer', rounds: 2, userOutcome: { kind: 'offer' }, pending: undefined });
  expect(one({ outcome: { kind: 'gone', at: at(12) } }, mark('withdrawn', at(13)))).toMatchObject({ resolution: 'withdrawn', userOutcome: { kind: 'withdrawn' }, pending: { outcome: { kind: 'withdrawn' } } });
  expect(one({ outcome: { kind: 'withdrawn', at: at(13) } }, mark('gone', at(12)))).toMatchObject({ resolution: 'withdrawn' });
});

it('joins the analysis of an original posting to the one it was found from, also without a folder', () => {
  const hirify = analysis('h1', 'Acme', { url: 'https://hirify.me/jobs/1-pm', sourceUrl: 'https://acme.com/jobs/7?utm_source=x' });
  const own = analysis('o1', 'Acme Inc', { url: 'https://acme.com/jobs/7', createdAt: at(2) });
  const list = vacancies({ applications: [], analyses: [hirify, own, analysis('z', 'Zeta')], notes: {} }, now);
  expect(list.map((v) => v.ids)).toEqual([['o1', 'h1'], ['z']]);
  // With a folder that lists only the first one.
  const [v] = vacancies({ applications: [app({ sessionIds: ['h1'] })], analyses: [hirify, own], notes: {} }, now);
  expect(v!.ids).toEqual(['o1', 'h1']);
});

it('says whose move it is by what the letters ask, and keeps an interview ahead (the user, 2026-12-07)', () => {
  const hr = 'talent@acme.com';
  const invite = { ...letter('interview', 15, hr), asks: true, meeting: { at: '2026-11-21', by: true } };
  // Before the last day the interview is the user's step.
  expect(one({ interviewAt: at(15), mail: [invite] })).toMatchObject({ phase: 'interview', todo: 'meeting', meeting: { at: '2026-11-21', by: true }, waitingDays: undefined });
  // Done: the company's move, whoever wrote the confirmation.
  const done = { ...letter('other', 19, hr), asks: false, meeting: { at: '', held: true } };
  const after = one({ interviewAt: at(15), mail: [invite, { ...letter('other', 17, hr), asks: true }, done] });
  expect(after).toMatchObject({ phase: 'interview', todo: undefined, waitingDays: 1 });
  expect(after.meeting).toBeUndefined();
  // A person's letter judged before `asks` still waits for an answer; one that asks nothing does not, one of no-reply that asks does.
  expect(one({ mail: [letter('other', 18)] }).todo).toBe('reply');
  expect(one({ mail: [{ ...letter('other', 18), asks: false }] })).toMatchObject({ todo: undefined, waitingDays: 2 });
  expect(one({ mail: [{ ...letter('other', 18, 'no-reply@ats.com'), asks: true }] }).todo).toBe('reply');
  // A receipt waits for the user only when it asks for a step (a link, a questionnaire).
  expect(one({ mail: [{ ...letter('received', 18, 'no-reply@ats.com'), asks: true }] })).toMatchObject({ turn: 'me', todo: 'reply' });
  expect(one({ mail: [{ ...letter('received', 18, 'no-reply@ats.com'), asks: false }] }).todo).toBeUndefined();
  // What it asks for is said beside "Ждём меня".
  expect(stepDetail(one({ mail: [{ ...letter('received', 18, 'no-reply@ats.com'), asks: true, step: 'перейти по ссылке' }] }))).toBe('✍ перейти по ссылке');
  // An automatic letter after it does not settle what a letter asked; a letter of a person that asks nothing does.
  const link = { ...letter('received', 17, 'no-reply@ats.com'), asks: true };
  const receipt = { ...letter('received', 18, 'no-reply@ats.com'), asks: false };
  expect(one({ mail: [link, receipt] })).toMatchObject({ turn: 'me', todo: 'reply' });
  expect(one({ mail: [link, { ...receipt, kind: 'other' }] })).toMatchObject({ turn: 'me', todo: 'reply' }); // a voluntary survey
  expect(one({ mail: [link, { ...receipt, kind: 'other', from: 'acme@myworkday.com' }] }).turn).toBe('me');
  expect(one({ mail: [link, { ...letter('other', 18), asks: false }] }).turn).toBe('them');
  // A recruiter in Telegram is a person; a robot's cancellation of the interview is news.
  expect(one({ mail: [link, { ...receipt, kind: 'other', id: 'tg-c1-2', from: 'Ann @ann (Telegram)' }] })).toMatchObject({ turn: 'them', phase: 'talk' });
  expect(one({ mail: [link, { ...receipt, kind: 'other', id: 'tg-12', from: 'Hirify (Telegram @hirifyme_bot)' }] })).toMatchObject({ turn: 'me', phase: 'sent' });
  expect(one({ mail: [link, { ...receipt, kind: 'other', meeting: { at: at(22), cancelled: true } }] }).turn).toBe('them');
  // The step done, "them" set by hand: the receipt after it changes nothing, also when it is what marks it as sent.
  expect(one({ mail: [{ ...link, kind: 'other' }, { ...receipt, date: at(19) }], appliedAt: at(19), appliedBy: 'letter', turn: { kind: 'them', at: at(18) } }).turn).toBe('them');
  expect(one({ mail: [link, { ...receipt, date: at(19) }], turn: { kind: 'them', at: at(18) } }).turn).toBe('them');
});

it('finds the interview ahead: the time named last, unless it passed or one took place since', () => {
  const m = (day: number, meeting: MailRef['meeting']) => ({ ...letter('interview', day), id: `l${day}`, meeting });
  const ahead = (...mail: MailRef[]) => nextMeeting(meetingsOf(mail), now)?.time;
  expect(ahead(m(15, { at: at(22) }))).toBe(at(22));
  expect(ahead(m(15, { at: at(22) }), m(16, { at: at(25) }))).toBe(at(25));
  expect(ahead(m(15, { at: at(19) }))).toBeUndefined();
  expect(ahead(m(15, { at: at(22) }), m(16, { at: '', held: true }))).toBeUndefined();
  // A day alone lasts till its end.
  expect(ahead(m(15, { at: '2026-11-20', by: true }))).toBe('2026-11-20');
});

it('counts the rounds that took place or are set for a time, and keeps the move the user gave until something comes after it', () => {
  const m = (day: number, meeting: MailRef['meeting']) => ({ ...letter('interview', day), meeting });
  expect(one({ interviewAt: at(10), mail: [m(10, { at: at(12) }), m(13, { at: at(15) }), m(16, { at: at(24) })] }).rounds).toBe(3);
  // Not a last day, nor one ahead that a refusal or a cancellation took away.
  expect(one({ interviewAt: at(10), mail: [m(10, { at: at(12) }), m(16, { at: at(24), by: true })] }).rounds).toBe(1);
  expect(one({ interviewAt: at(10), rejectedAt: at(17), mail: [m(10, { at: at(12) }), m(16, { at: at(24) })] }).rounds).toBe(1);
  // Nor once its time has passed.
  expect(one({ interviewAt: at(10), rejectedAt: at(14), mail: [m(10, { at: at(12) }), m(13, { at: at(16) })] }).rounds).toBe(1);
  // Added by hand and named by a letter: one.
  expect(one({ mail: [m(16, { at: at(24) })], meetings: [{ id: 'a', at: at(24) }] }).rounds).toBe(1);
  expect(one({ interviewAt: at(10), mail: [m(10, { at: at(12) }), m(16, { at: at(24) }), m(17, { at: at(24), cancelled: true })] }).rounds).toBe(1);
  expect(one({ meetings: [{ id: 'a', at: at(11) }, { id: 'b', at: at(14) }] })).toMatchObject({ phase: 'interview', rounds: 2 });
  // Set before the rounds were counted: at least so many.
  expect(one({ interviewAt: at(10), interviewRounds: 3 }).rounds).toBe(3);
  const asking = { ...letter('other', 15), asks: true };
  expect(one({ mail: [asking] })).toMatchObject({ turn: 'me', todo: 'reply' });
  expect(one({ mail: [asking], turn: { kind: 'them', at: at(16) } })).toMatchObject({ turn: 'them', turnByHand: true, todo: undefined, waitingDays: 4 });
  expect(one({ mail: [asking, { ...letter('other', 17), asks: true }], turn: { kind: 'them', at: at(16) } })).toMatchObject({ turn: 'me', todo: 'reply' });
  expect(one({ appliedAt: at(14), turn: { kind: 'me', at: at(15) } })).toMatchObject({ turn: 'me', todo: 'mine' });
});

it('puts the ball in the middle while an interview is ahead, and on their side right after it (the user, 2026-12-07)', () => {
  const invite = { ...letter('interview', 15), asks: true };
  const set = (day: number) => ({ ...letter('interview', 16), asks: false, meeting: { at: at(day) } });
  expect(one({ interviewAt: at(15), mail: [invite, set(22)] })).toMatchObject({ turn: 'meeting', todo: 'meeting', meeting: { at: at(22) } });
  // A later letter that asks something: still the interview, the answer said beside.
  expect(one({ interviewAt: at(15), mail: [invite, set(22), { ...letter('other', 17), asks: true }] })).toMatchObject({ turn: 'meeting', reply: true });
  // Past, nothing since: theirs, counted from it; a letter after it that asks is the user's again.
  expect(one({ interviewAt: at(15), mail: [invite, set(18)] })).toMatchObject({ turn: 'them', waitingDays: 2, rounds: 1 });
  expect(one({ interviewAt: at(15), mail: [invite, set(18), { ...letter('other', 19), asks: true }] })).toMatchObject({ turn: 'me', todo: 'reply' });
  // A cancelled one is gone; one cancelled without a time is the one named last before it.
  const cancel = (day: number, time = '') => ({ ...letter('other', day), asks: false, meeting: { at: time, cancelled: true } });
  expect(one({ interviewAt: at(15), mail: [set(25), cancel(17)] }).meeting).toBeUndefined();
  expect(one({ interviewAt: at(15), mail: [{ ...set(25), id: 'a' }, cancel(17), { ...letter('interview', 18), asks: false, meeting: { at: at(23) } }] }).meeting).toEqual({ at: at(23) });
});

it('takes the two switches by hand: both is waiting for each other, neither the interview (the user, 2026-12-07)', () => {
  const asking = { ...letter('other', 15), asks: true };
  expect(one({ mail: [asking], turn: { kind: 'meeting', at: at(16) } })).toMatchObject({ turn: 'meeting', turnByHand: true, todo: 'reply', waitingDays: undefined });
  expect(one({ appliedAt: at(14), turn: { kind: 'meeting', at: at(16) } })).toMatchObject({ turn: 'meeting', todo: undefined });
  expect(one({ appliedAt: at(14), turn: { kind: 'both', at: at(16) } })).toMatchObject({ turn: 'both', todo: 'mine', waitingDays: 4 });
});

it('keeps one interview per moment: a held letter, a moved time, a cancellation and a time that is none', () => {
  const m = (id: string, day: number, meeting: MailRef['meeting']) => ({ ...letter('interview', day), id, meeting });
  const times = (...mail: MailRef[]) => meetingsOf(mail).map((x) => `${x.time}${x.held ? ' held' : ''}`);
  // Set, then "thank you for the interview": one round.
  expect(times(m('a', 10, { at: at(12) }), m('b', 12, { at: '', held: true }))).toEqual([`${at(12)} held`]);
  // Moved while it was ahead: the new time only; one moment written two ways is one.
  expect(times(m('a', 10, { at: at(12) }), m('b', 11, { at: at(14) }))).toEqual([at(14)]);
  expect(times(m('a', 10, { at: '2026-11-12T10:00:00Z' }), m('b', 11, { at: '2026-11-12T10:00:00+00:00' }))).toEqual(['2026-11-12T10:00:00+00:00']);
  // A round that took place stays when the next is set.
  expect(times(m('a', 10, { at: at(12) }), m('b', 13, { at: at(25) }))).toEqual([at(12), at(25)]);
  // One added by hand is the letter's of the same day; the letters change nothing else of it.
  const byHand = (add: string, ...mail: MailRef[]) => meetingsOf(mail, [{ id: 'h', at: add, addedAt: at(9) }]).map((x) => `${x.time}${x.held ? ' held' : ''}`);
  expect(byHand(at(12), m('a', 10, { at: at(12) }))).toEqual([at(12)]);
  expect(byHand(at(12), m('a', 10, { at: '2026-11-12' }))).toEqual(['2026-11-12']);
  expect(byHand(at(12), m('a', 10, { at: at(12) }), m('b', 11, { at: at(14) }))).toEqual([at(14), at(12)]);
  expect(byHand(at(12), m('a', 12, { at: '', held: true }))).toEqual([' held']);
  expect(byHand(at(15), m('a', 5, { at: at(8) }), m('b', 9, { at: '', held: true }))).toEqual([`${at(8)} held`, at(15)]);
  // A cancellation with a time unknown removes nothing.
  expect(times(m('a', 10, { at: at(12) }), m('b', 13, { at: at(25) }), m('c', 14, { at: at(11), cancelled: true }))).toEqual([at(12), at(25)]);
});

it('takes an interview added by hand for an invitation: an answer, proof of sending, and it reopens a refusal before it', () => {
  expect(one({ status: 'ready', appliedAt: undefined, meetings: [{ id: 'h', at: at(15) }] })).toMatchObject({ sent: true, answered: true });
  expect(one({ rejectedAt: at(10), meetings: [{ id: 'h', at: at(15) }] }).resolution).toBeUndefined();
});

it('flags a vacancy whose letters say something unclear of an interview', () => {
  expect(one({ mail: [{ ...letter('interview', 15), meeting: { at: at(22), unsure: true } }] })).toMatchObject({ doubt: true });
  expect(meetingsOf([{ ...letter('interview', 15), meeting: { at: at(22), unsure: true } }])).toMatchObject([{ unsure: true }]);
  expect(one({ mail: [{ ...letter('interview', 15), meeting: { at: at(22) } }] }).doubt).toBeUndefined();
});

it('reopens by an interview added by hand only an outcome set before it was added, whenever its time', () => {
  const ahead = new Date(Date.now() + 7 * 86_400_000).toISOString();
  // Booked on day 3, refused on day 7: refused, also once the interview's time has passed.
  expect(one({ status: 'applied', appliedAt: at(1), rejectedAt: at(7), meetings: [{ id: 'h', at: at(10), addedAt: at(3) }] }).resolution).toBe('rejected');
  // Refused on day 5, invited on day 8 for a time ahead: open again.
  expect(one({ status: 'applied', appliedAt: at(1), rejectedAt: at(5), meetings: [{ id: 'h', at: ahead, addedAt: at(8) }] }).resolution).toBeUndefined();
});

it('finds a vacancy by e-mail: its own, one in its text, a robot that wrote; never by the address of the user', () => {
  const v = one({ emails: [{ address: 'sam.lee@acme.com', source: 'letter' }], mail: [letter('received', 4, 'Acme <no-reply@ats.com>'), letter('other', 5, me)] }, { analyses: [analysis('s1', 'Acme', { emails: ['jobs@acme.com'] })] });
  for (const q of ['sam.lee@acme.com', 'samlee@acme', 'Jobs@acme.com', 'no-reply@ats', 'acme pm']) expect(foundBy(q, v), q).toBe(true);
  for (const q of ['myname@gmail.com', 'jobs@other.com']) expect(foundBy(q, v), q).toBe(false);
  // Elsewhere as written: a note, a link.
  expect(foundBy('ann.b@x.com https://medium.com/@acme', v, 'to ann.b@x.com', 'https://medium.com/@acme/job')).toBe(true);
  // Only analysed: by its text.
  expect(foundBy('hr@beta.com', vacancies({ applications: [], analyses: [analysis('b', 'Beta', { emails: ['hr@beta.com'] })], notes: {} }, now)[0]!)).toBe(true);
});

it('a vacancy whose letters only are kept (no folder yet) is still to be decided, not a draft', () => {
  expect(one({ noFolder: true, status: 'prepared', appliedAt: undefined })).toMatchObject({ phase: 'fits', todo: 'fits', folder: true, noFolder: true, last: { what: 'analysis' } });
  expect(one({ noFolder: true, status: 'prepared', appliedAt: undefined, mail: [letter('other', 5)] })).toMatchObject({ phase: 'talk', sent: false });
});

it('an outcome kept by the address of two applications is of the one begun anew, not of the one sent', () => {
  const url = 'https://jobs.com/x';
  // The one sent first: it was changed last (putApplications).
  const list = vacancies({
    applications: [app({ urls: [url] }), app({ folder: 'new', again: true, status: 'prepared', appliedAt: undefined, sessionIds: ['s2'], urls: [url] })],
    analyses: [analysis('s1', 'Acme', { url }), analysis('s2', 'Acme', { url, createdAt: at(5) })],
    notes: {}, ...(mark('notMine', at(6), 's2', url) as object),
  }, now);
  expect(list.map((v) => [v.ids, v.outcome])).toEqual([[['s1'], undefined], [['s2'], 'notMine']]);
});
