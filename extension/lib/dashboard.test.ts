import { expect, it } from 'vitest';
import type { MailKind, MailRef } from '../../shared/mail.ts';
import type { Application } from './companion.ts';
import { type Analysis, funnel, isDecided, sentByDay, shares, vacancies } from './dashboard.ts';
import { isEmptyTab } from './empty-tab.ts';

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

it('says how far a vacancy is, and what can be done', () => {
  expect(one({})).toMatchObject({ phase: 'sent', todo: 'quiet', waitingDays: 17, answered: false, template: 'pmo', last: { what: 'applied' } });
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
  expect(loose({ q2: no, q4: yes })).toMatchObject({ phase: 'unfit', failed: ['q2'], focus: ['ai'] });
});

it('counts an application as sent by its letters, and never asks to mark it', () => {
  const ready = { status: 'ready', appliedAt: undefined } as const;
  expect(one({ ...ready, mail: [letter('rejected', 18)], rejectedAt: at(18) })).toMatchObject({ resolution: 'rejected', sent: true, answered: true, todo: undefined });
  expect(one({ ...ready, mail: [letter('other', 5, me), letter('other', 6), letter('other', 7, me)] })).toMatchObject({ phase: 'talk', sent: true, todo: 'quiet', waitingDays: 13 });
  expect(one({ ...ready, mail: [letter('received', 5, 'no-reply@ats.com')] })).toMatchObject({ phase: 'sent', todo: 'quiet' });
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
    { key: 'pmo', sent: 1, answered: 0, interview: 0, rejected: 0 },
    { key: 'standard', sent: 1, answered: 1, interview: 1, rejected: 0 },
  ]);
  const days = sentByDay([...list, { sent: false, appliedAt: at(4) }], 3, new Date(at(4)));
  expect(days.map((d) => d.count)).toEqual([0, 2, 0]);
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
  expect(funnel(list).map(({ count, ended }) => [count, ended])).toEqual([[5, {}], [4, { rejected: 1 }], [3, { rejected: 1 }]]);
  // Each round a step of its own.
  const more = vacancies({ applications: [app({ interviewAt: at(5) }), app({ folder: 'b', sessionIds: ['s2'], interviewAt: at(5), rejectedAt: at(9) })], analyses: [], notes: {}, rounds: { s2: 3 } }, now);
  expect(funnel(more).slice(2).map(({ round, count, ended }) => [round, count, ended])).toEqual([[1, 2, {}], [2, 1, {}], [3, 1, { rejected: 1 }]]);
});

it('knows an empty tab, but not one on its way to a page', () => {
  for (const url of ['', 'about:blank', 'chrome://newtab/', 'chrome://new-tab-page/', 'edge://newtab/', 'chrome://new-tab-page-third-party/']) expect(isEmptyTab({ url })).toBe(true);
  for (const url of ['https://a.com', 'chrome://extensions/', 'http://newtab/', 'chrome://newtab.com/', 'about:blank#x']) expect(isEmptyTab({ url })).toBe(false);
  expect(isEmptyTab({ url: 'chrome://newtab/', pendingUrl: 'https://mail.google.com/' })).toBe(false);
  expect(isEmptyTab({ url: '', pendingUrl: 'chrome://newtab/' })).toBe(true);
});

it('costs a vacancy as History does: the whole application, else its analyses; unknown when any part is', () => {
  const row = (id: string, costUsd: number | null, more = {}) => ({ id, costUsd, applicationCostUsd: null, application: null, ...more });
  // The application's own sum (its chats and searches too), not this analysis alone.
  expect(one({}, { costs: [row('s1', 0.1, { application: 'f', applicationCostUsd: 0.35, provider: 'subscription' })] })).toMatchObject({ costUsd: 0.35, costApprox: true, application: true, folder: true, marked: true });
  const loose = (costs: object[]) => vacancies({ applications: [], analyses: [analysis('a1', 'X', { url: 'https://jobs.com/z' }), analysis('a2', 'X', { url: 'https://jobs.com/z' })], notes: {}, costs } as any, now)[0]!;
  expect(loose([row('a1', 0.1), row('a2', 0.05)]).costUsd).toBeCloseTo(0.15);
  expect(loose([row('a1', 0.1)])).toMatchObject({ costUsd: null, application: false, folder: false });
  expect(vacancies({ applications: [app({ sessionIds: ['manual-1'], manual: 'manual-1' })], analyses: [], notes: {}, costs: [] }, now)[0]!.costUsd).toBe(0);
});

const mark = (kind: string, at = '', ...keys: string[]) => ({ outcomes: Object.fromEntries((keys.length ? keys : ['s1']).map((k) => [k, { kind, at }])) });

it('shows the user\'s outcome, with nothing to do, unless it was sent after it; each outcome counts as decided', () => {
  const loose = (marks: object) => vacancies({ applications: [], analyses: [analysis('s1')], notes: {}, ...marks }, now)[0]!;
  for (const kind of ['duplicate', 'notMine', 'gone']) {
    expect(loose(mark(kind))).toMatchObject({ phase: 'fits', resolution: kind, todo: undefined });
    expect(isDecided(loose(mark(kind)))).toBe(true);
    expect(one({ status: 'ready', appliedAt: undefined }, mark(kind))).toMatchObject({ phase: 'draft', resolution: kind, todo: undefined });
    // Sent after it: in progress again; set after the sending, it holds.
    expect(one({}, mark(kind))).toMatchObject({ phase: 'sent', resolution: undefined, todo: 'quiet' });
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
