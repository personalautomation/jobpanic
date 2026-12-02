import { beforeEach, expect, it, vi } from 'vitest';
import { searchWorkday } from './boards.ts';

const board = (co: string) => ({ ats: 'workday', slug: `${co}/jobs`, url: `https://${co}.wd1.myworkdayjobs.com/jobs` });
const job = (title: string) => ({ title, externalPath: `/job/${title}` });
let answers: Record<string, () => Response>;
const byCompanion = vi.fn();

beforeEach(() => {
  byCompanion.mockReset().mockResolvedValue([{ title: 'from curl', url: 'u' }]);
  vi.stubGlobal('fetch', async (url: string) => answers[new URL(url).hostname.split('.')[0]!]!());
});

it('asks Workday itself; an empty list is an answer, so the companion is not needed', async () => {
  answers = { a: () => Response.json({ jobPostings: [job('PM')] }), b: () => Response.json({ jobPostings: [] }) };
  expect(await searchWorkday([board('a'), board('b')], 'PM', byCompanion)).toEqual([{ title: 'PM', url: 'https://a.wd1.myworkdayjobs.com/jobs/job/PM' }]);
  expect(byCompanion).not.toHaveBeenCalled();
});

it('leaves only the boards that refused, failed or sent no list to the companion', async () => {
  answers = {
    a: () => Response.json({ jobPostings: [job('PM')] }),
    b: () => new Response('', { status: 429 }),
    c: () => { throw new TypeError('network'); },
    d: () => new Response('<html>'),
    e: () => Response.json({ error: 'x' }),
  };
  expect((await searchWorkday(['a', 'b', 'c', 'd', 'e'].map(board), 'PM', byCompanion)).map((j) => j.title)).toEqual(['PM', 'from curl']);
  expect(byCompanion.mock.calls[0]![0].map((b: any) => b.slug)).toEqual(['b/jobs', 'c/jobs', 'd/jobs', 'e/jobs']);
});

it('keeps what it found when the companion is off, and never asks another host', async () => {
  answers = { a: () => Response.json({ jobPostings: [job('PM')] }), b: () => new Response('', { status: 429 }) };
  byCompanion.mockRejectedValue(new Error('off'));
  expect(await searchWorkday([board('a'), board('b'), { ...board('a'), url: 'https://evil.example/jobs' }], 'PM', byCompanion)).toHaveLength(1);
});
