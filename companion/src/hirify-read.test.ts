import { afterEach, expect, it, vi } from 'vitest';
import { HirifyGone, readHirifyVacancy } from './hirify-vacancy.ts';

afterEach(() => vi.unstubAllGlobals());

/** The API does not know the vacancy; its page answers with `page`. */
const site = (page: () => Response) =>
  vi.stubGlobal('fetch', async (url: string) => (String(url).includes('/api/agent') ? Response.json({ ok: false }, { status: 404 }) : page()));

it("a page cut off while it is read is said in our words, not as the browser's abort", async () => {
  site(() => new Response(new ReadableStream({ start: (c) => c.error(new DOMException('The operation was aborted due to timeout', 'TimeoutError')) })));
  await expect(readHirifyVacancy('key', '12-pm')).rejects.toThrow(/страницу прочитать не удалось|could not be read/);
});

it('a page read, and one taken down by Hirify\'s own word', async () => {
  site(() => new Response(`<main><h1>PM</h1><p>${'text '.repeat(60)}</p></main>`));
  expect((await readHirifyVacancy('key', '12-pm')).page.title).toBe('PM');
  site(() => Response.json({ statusMessage: 'Job no longer available', data: { vacancy_id: 12 } }, { status: 410 }));
  await expect(readHirifyVacancy('key', '12-pm')).rejects.toBeInstanceOf(HirifyGone);
});
