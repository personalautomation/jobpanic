import path from 'node:path';
import { expect, it } from 'vitest';
import { type Application, listApplications, readApplication, writeApplication } from './applications.ts';
import { store } from './store.ts';

const root = '/r';
const app = (o: Partial<Application>): Application =>
  ({ createdAt: 'c', company: 'Acme', title: 'PM', position: 'PM', urls: [], sessionIds: [], cvFile: '', status: 'prepared', ...o }) as Application;
const letter = (id: string, date: string) => ({ id, threadId: `t-${id}`, url: '', date, from: 'hr@acme.com', subject: 's', kind: 'received' as const, file: `mail/${id}.md` });

it('reads an application back as it was written, its lists in their order, an empty list kept', () => {
  const a = app({
    sessionIds: ['s2', 's1'], urls: ['https://b.com/2', 'https://a.com/1'], mail: [letter('m2', '2026-12-02'), letter('m1', '2026-12-01')],
    emails: [{ address: 'hr@acme.com', source: 'letter' }], notes: [{ id: 'n', at: 'x', text: 't' }], telegram: { contacts: ['@x'] },
  });
  writeApplication(path.join(root, 'A'), a);
  expect(readApplication(path.join(root, 'A'))).toEqual(a);
  writeApplication(path.join(root, 'B'), app({ mail: [] }));
  expect(readApplication(path.join(root, 'B'))!.mail).toEqual([]);
  expect(readApplication(path.join(root, 'C'))).toBeNull();
});

it('refuses an analysis or a letter that is another vacancy\'s, and changes nothing then', () => {
  writeApplication(path.join(root, 'A'), app({ sessionIds: ['s1'], mail: [letter('m1', '2026-12-01')] }));
  expect(() => writeApplication(path.join(root, 'B'), app({ sessionIds: ['s1'] }))).toThrow(/другой вакансии/);
  expect(() => writeApplication(path.join(root, 'B'), app({ mail: [letter('m1', '2026-12-01')] }))).toThrow(/другой вакансии/);
  expect(listApplications(root).map((r) => r.folder)).toEqual([path.join(root, 'A')]);
});

it('keeps the audit journal only added to', () => {
  const d = store();
  d.prepare("INSERT INTO audit (at, channel, body) VALUES ('t', 'gmail', '{}')").run();
  expect(() => d.exec('DELETE FROM audit')).toThrow(/only added to/);
  expect(() => d.exec("UPDATE audit SET body = 'x'")).toThrow(/only added to/);
});

it('reads a file of before in once, leaves one it cannot read, and takes back one cut off before it was read in', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const { readIn } = await import('./store.ts');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-readin-'));
  const file = path.join(dir, 'x.json');
  const got: string[] = [];
  fs.writeFileSync(file, '{"a":1}');
  expect(readIn(file, (t) => got.push(JSON.parse(t).a))).toBe(true);
  expect(readIn(file, (t) => got.push(t))).toBe(false);
  expect(got).toEqual([1]);
  expect(fs.readdirSync(dir)).toEqual([]);
  fs.writeFileSync(file, '{"a":');
  expect(readIn(file, (t) => JSON.parse(t))).toBe(false);
  expect(fs.readdirSync(dir)).toEqual(['x.json']);
  fs.renameSync(file, `${file}.importing`);
  fs.writeFileSync(`${file}.importing`, '{"a":2}');
  expect(readIn(file, (t) => got.push(JSON.parse(t).a))).toBe(true);
  expect(got).toEqual([1, 2]);
});

it('belongs to one root: a request naming another is refused', async () => {
  const { ownRoot, setRoot } = await import('./store.ts');
  expect(ownRoot('/any')).toBe('/any');
  expect(ownRoot('/real')).toBe('/real'); // no vacancy yet: followed
  writeApplication('/real/A', app({}));
  expect(() => ownRoot('/test')).toThrow(/JOBPANIC_DB/);
  setRoot('/moved'); // npm run root
  expect(ownRoot('/moved')).toBe('/moved');
});
