import { describe, expect, it } from 'vitest';
import { type Markable, applyClick, applyMark, handInvitedAt, isClosed, refusedNow, inOrder, sentByProof, takenBack } from './marks.ts';
import { mergeTurns } from './chat.ts';

const at = (n: number) => `2026-01-0${n}T00:00:00.000Z`;

it('applies a click made now also when the clock went back, and later marks are compared with it', () => {
  const app: Markable = { status: 'applied', appliedAt: at(5), appliedChangedAt: at(5) };
  applyClick(app, { kind: 'applied', value: false, at: at(2) });
  expect(app).toEqual({ status: 'prepared', appliedChangedAt: at(2) });
  expect(applyMark(app, { kind: 'applied', value: true, at: at(1) })).toBe(false);
});

describe('applyMark, for marks that waited', () => {
  it('lets the later change win, also when that one took the mark back', () => {
    const app: Markable = { status: 'prepared' };
    expect(applyMark(app, { kind: 'applied', value: true, at: at(2) })).toBe(true);
    expect(applyMark(app, { kind: 'applied', value: false, at: at(4) })).toBe(true);
    expect(applyMark(app, { kind: 'applied', value: true, at: at(3) })).toBe(false);
    expect(app).toEqual({ status: 'prepared', appliedChangedAt: at(4) });
  });
  it('compares with the date of a mark saved before the change times were', () => {
    const app: Markable = { status: 'applied', appliedAt: at(3), readyAt: at(1) };
    expect(applyMark(app, { kind: 'applied', value: false, at: at(2) })).toBe(false);
    expect(applyMark(app, { kind: 'applied', value: false, at: at(4) })).toBe(true);
    expect(app.status).toBe('ready');
  });
  it('keeps the two marks apart', () => {
    const app: Markable = { status: 'applied', appliedAt: at(5) };
    expect(applyMark(app, { kind: 'interview', value: true, at: at(2) })).toBe(true);
    expect(app).toMatchObject({ status: 'applied', interviewAt: at(2) });
  });
});

it('sends "Application sent" before "Interview", whatever was clicked first', () => {
  const m = (kind: 'applied' | 'interview', n: number) => ({ id: 's', kind, value: true, at: at(n) });
  expect(inOrder([m('interview', 1), m('applied', 3), m('applied', 2)]).map((x) => x.kind + x.at[9])).toEqual(['applied2', 'applied3', 'interview1']);
});

it('keeps the turns of both chats, each once', () => {
  const t = (n: number) => ({ at: at(n), question: `q${n}`, text: '', model: '', costUsd: null });
  expect(mergeTurns([t(1), t(2)], [t(2), t(3)]).map((x) => x.question)).toEqual(['q1', 'q2', 'q3']);
});

it('keeps a rejection apart from the interview and the status', () => {
  const app: Markable = { status: 'applied', appliedAt: at(1), interviewAt: at(2) };
  expect(applyMark(app, { kind: 'rejected', value: true, at: at(3) })).toBe(true);
  expect(app).toMatchObject({ status: 'applied', interviewAt: at(2), rejectedAt: at(3) });
  applyClick(app, { kind: 'rejected', value: false, at: at(4) });
  expect(app.rejectedAt).toBeUndefined();
  expect(applyMark(app, { kind: 'rejected', value: true, at: at(3) })).toBe(false);
});

describe('"Application sent" by what proves it', () => {
  const me = 'https://mail.google.com/mail/u/0/?authuser=me%40gmail.com#all/1';
  const letter = (n: number, kind: string, from = 'jobs@acme.com') => ({ kind, from, url: me, date: at(n) });

  it('follows a receipt, a refusal, an invitation or the user\'s own letter, with the first one\'s date', () => {
    for (const l of [letter(2, 'received'), letter(2, 'rejected'), letter(2, 'interview'), letter(2, 'other', 'Me <me@gmail.com>')]) {
      const app: Markable & { mail: unknown[] } = { status: 'ready', readyAt: at(1), mail: [letter(3, 'received'), l] };
      expect(sentByProof(app as never)).toBe(true);
      expect(app).toMatchObject({ status: 'applied', appliedAt: at(2), appliedBy: 'letter' });
      expect(sentByProof(app as never)).toBe(false);
    }
  });

  it('not a person\'s letter that says none of it', () => {
    const app = { status: 'prepared' as const, mail: [letter(2, 'other')] };
    expect(sentByProof(app)).toBe(false);
    expect(app.status).toBe('prepared');
  });

  it('goes when the conversation is taken away, and never overrides a click', () => {
    const app: Markable & { mail: ReturnType<typeof letter>[] } = { status: 'ready', readyAt: at(1), mail: [letter(2, 'received')] };
    sentByProof(app);
    app.mail = [];
    expect(sentByProof(app)).toBe(true);
    expect(app).toEqual({ status: 'ready', readyAt: at(1), mail: [] });

    app.mail = [letter(2, 'received')];
    sentByProof(app);
    applyClick(app, { kind: 'applied', value: false, at: at(3) }); // the user says it was not
    expect(app.appliedBy).toBeUndefined();
    expect(sentByProof(app)).toBe(false);
    expect(app.status).toBe('ready');

    const clicked: Markable & { mail: ReturnType<typeof letter>[] } = { status: 'applied', appliedAt: at(5), mail: [letter(6, 'received')] };
    expect(sentByProof(clicked)).toBe(false); // an old click without appliedChangedAt
    expect(clicked.appliedAt).toBe(at(5));
  });

  it('follows a refusal or an interview clicked without a letter, the earliest proof\'s date, and goes with the mark', () => {
    const app: Markable & { mail: ReturnType<typeof letter>[] } = { status: 'ready', readyAt: at(1), mail: [letter(5, 'received')] };
    applyClick(app, { kind: 'rejected', value: true, at: at(3) });
    expect(sentByProof(app)).toBe(true);
    expect(app).toMatchObject({ status: 'applied', appliedAt: at(3), appliedBy: 'mark' });
    applyClick(app, { kind: 'rejected', value: false, at: at(6) });
    expect(sentByProof(app)).toBe(true); // the letter still says so
    expect(app).toMatchObject({ status: 'applied', appliedAt: at(5), appliedBy: 'letter' });
    const alone: Markable = { status: 'prepared' };
    applyClick(alone, { kind: 'interview', value: true, at: at(2) });
    sentByProof(alone);
    expect(alone).toMatchObject({ status: 'applied', appliedAt: at(2), appliedBy: 'mark' });
  });

  it('a waiting click wins over the letters, also one made before the letter', () => {
    const app: Markable & { mail: ReturnType<typeof letter>[] } = { status: 'ready', mail: [letter(4, 'received')] };
    sentByProof(app);
    expect(applyMark(app, { kind: 'applied', value: true, at: at(3) })).toBe(true);
    expect(app).toMatchObject({ status: 'applied', appliedAt: at(3), appliedChangedAt: at(3) });
    expect(app.appliedBy).toBeUndefined();
  });
});

it('dates an interview added by hand by when it was added, for everything', () => {
  expect(handInvitedAt({ id: 'h', at: '2026-12-20T10:00:00Z', addedAt: '2026-12-08T09:00:00Z' })).toBe('2026-12-08T09:00:00Z');
  expect(handInvitedAt({ id: 'h', at: '2026-12-01T10:00:00Z', addedAt: '2026-12-08T09:00:00Z' })).toBe('2026-12-08T09:00:00Z');
  expect(handInvitedAt({ id: 'h', at: '2026-12-01T10:00:00Z' })).toBe('2026-12-01T10:00:00Z');
  const app: Markable = { status: 'ready', meetings: [{ id: 'h', at: '2999-01-01T10:00:00Z', addedAt: '2026-12-01T09:00:00.000Z' }] };
  expect(sentByProof(app)).toBe(true);
  expect(app).toMatchObject({ status: 'applied', appliedAt: '2026-12-01T09:00:00.000Z', appliedBy: 'mark' });
});

it('takes an outcome back by a later interview, one without applying by a later sending too', () => {
  const at = '2026-12-28T10:00:00Z';
  expect(takenBack({ kind: 'notMine', at }, '2026-12-28T11:00:00Z')).toBe(true);
  expect(takenBack({ kind: 'notMine', at }, '2026-12-28T09:00:00Z')).toBe(false);
  expect(takenBack({ kind: 'notMine', at })).toBe(false);
  expect(takenBack({ kind: 'withdrawn', at }, '2026-12-28T11:00:00Z')).toBe(false);
  expect(takenBack({ kind: 'withdrawn', at }, undefined, '2026-12-28T11:00:00Z')).toBe(true);
  expect(takenBack({ kind: 'offer', at }, undefined, '2026-12-28T11:00:00Z')).toBe(false);
  expect(isClosed({})).toBe(false);
  expect(isClosed({ outcome: { kind: 'gone', at }, appliedAt: '2026-12-28T09:00:00Z' })).toBe(true);
  expect(isClosed({ outcome: { kind: 'gone', at }, meetings: [{ id: '1', at: '2026-12-30T09:00:00Z', addedAt: '2026-12-28T11:00:00Z' }] })).toBe(false);
  expect(isClosed({ rejectedAt: at })).toBe(true);
  expect(isClosed({ rejectedAt: at, interviewAt: '2026-12-28T09:00:00Z' })).toBe(true);
  expect(isClosed({ rejectedAt: at, interviewAt: '2026-12-28T11:00:00Z' })).toBe(false);
});

it('takes the last letter as the last word between a refusal and an interview, whatever order they were saved in', () => {
  const mail = (...list: ['rejected' | 'interview', number][]) => list.map(([kind, day]) => ({ kind, date: `2026-12-${day}T10:00:00.000Z` }));
  const [d10, d12] = ['2026-12-10T10:00:00.000Z', '2026-12-12T10:00:00.000Z'];
  expect(isClosed({ interviewAt: d10, rejectedAt: d12, mail: mail(['interview', 10], ['interview', 20], ['rejected', 12]) })).toBe(false);
  expect(isClosed({ rejectedAt: d10, interviewAt: d12, mail: mail(['rejected', 10], ['rejected', 20], ['interview', 12]) })).toBe(true);
  expect(refusedNow({ interviewAt: d10, rejectedAt: d12, mail: mail(['interview', 20]) })).toBe(false);
  expect(refusedNow({ interviewAt: d10, rejectedAt: d12 })).toBe(true);
  // A mark the user took back stays so.
  expect(isClosed({ mail: mail(['rejected', 10]) })).toBe(false);
});
