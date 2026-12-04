import { expect, it } from 'vitest';
import type { MailRef } from '../../shared/mail.ts';
import type { Application } from './companion.ts';
import { timeline } from './timeline.ts';

const at = (n: number) => `2026-12-0${n}T10:00:00.000Z`;
const letter = (id: string, n: number): MailRef => ({ id, threadId: id, url: '', date: at(n), from: '', subject: '', kind: 'other', file: '' });
const app: Application = { folder: 'C:\\F', createdAt: at(2), company: 'Acme', title: 'PM', cvFile: 'cv.docx', sessionIds: ['s1'], status: 'ready', readyAt: at(3) };
const analysis = (id: string, n: number) => ({ id, createdAt: at(n), report: '' });
const kinds = (...args: Parameters<typeof timeline>) => timeline(...args).map((e) => `${e.kind}${'letter' in e ? ` ${e.letter.id}` : 'analysis' in e ? ` ${e.analysis.id}` : ''}`);

it('puts the newest first, whatever the order they come in, and a mark above its letter', () => {
  const full = { ...app, status: 'applied' as const, appliedAt: at(4), rejectedAt: at(6), mail: [letter('a', 5), letter('b', 6)] };
  expect(kinds(full, [analysis('s1', 1), analysis('s2', 7)])).toEqual([
    'analysis s2', 'rejected', 'letter b', 'letter a', 'applied', 'ready', 'folder', 'analysis s1',
  ]);
});

it('has the changes of the resume once: where it was sent, else where it was ready', () => {
  const withResume = (a: Application) => timeline(a, []).filter((e) => 'resume' in e && e.resume).map((e) => e.kind);
  expect(withResume(app)).toEqual(['ready']);
  expect(withResume({ ...app, status: 'applied', appliedAt: at(4) })).toEqual(['applied']);
});

it('knows the letter a mark comes from, and that a click of the user has none', () => {
  const no = { ...letter('no', 5), kind: 'rejected' as const };
  const found = (rejectedAt: string) => timeline({ ...app, rejectedAt, mail: [letter('a', 5), no] }, []).find((e) => e.kind === 'rejected');
  expect(found(at(5))).toMatchObject({ letterId: 'no' });
  expect(found(at(6))).toMatchObject({ letterId: undefined });
});

it('leaves out what has no date, and works without an application', () => {
  expect(kinds({ ...app, createdAt: '', readyAt: undefined }, [])).toEqual([]);
  expect(kinds(null, [analysis('s1', 1)])).toEqual(['analysis s1']);
});

it('puts notes among the events, also without an application', () => {
  const note = { id: 'n', at: '2026-12-01T10:00:00.000Z', text: 'x' };
  expect(timeline(null, [], [note])).toEqual([{ kind: 'note', at: note.at, note }]);
});

it('puts every question of an analysis’s chat at its time, the newest one marked to go on with the chat', () => {
  const turn = (n: number) => ({ at: at(n), question: `q${n}`, text: 'a', model: 'm', costUsd: null });
  const events = timeline(null, [{ ...analysis('s1', 1), chat: [turn(2), turn(3)] }]);
  expect(events.map((e) => `${e.kind}${e.kind === 'chat' ? ` ${e.turn.question} ${e.last}` : ''}`)).toEqual(['chat q3 true', 'chat q2 false', 'analysis']);
});
