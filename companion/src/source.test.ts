import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { WebSearch } from '../../shared/source.ts';
import { searchOnce } from './source.ts';
import { putText } from './test-texts.ts';

let root: string;
const save = (id: string, clientId?: string) => {
  fs.mkdirSync(path.join(root, id));
  putText(path.join(root, id), 'text');
  fs.writeFileSync(path.join(root, id, 'meta.json'), JSON.stringify({ url: '', status: 'ok', clientId }));
};
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-search-'));
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

const found = (costUsd: number): WebSearch => ({ candidates: [], companyWebsite: 'https://acme.com', costUsd, raw: {} });
const slow = (costUsd: number) => vi.fn(async () => (await new Promise((r) => setTimeout(r, 5)), found(costUsd)));

it('pays for one search, whether the others ask during it or after it', async () => {
  save('S1');
  const search = slow(1);
  await Promise.all([searchOnce(root, 'S1', search), searchOnce(root, 'S1', search)]);
  expect((await searchOnce(root, 'S1', search)).costUsd).toBe(1);
  expect(search).toHaveBeenCalledTimes(1);
});

it('the same when the analysis is saved while the search is on its way', async () => {
  const search = slow(1);
  const first = searchOnce(root, 'client-1', search);
  save('S1', 'client-1');
  await Promise.all([first, searchOnce(root, 'client-1', search)]);
  expect((await searchOnce(root, 'client-1', search)).costUsd).toBe(1);
  expect(search).toHaveBeenCalledTimes(1);
  expect(fs.existsSync(path.join(root, 'S1', 'source-web.json'))).toBe(true);
});

it('searches again after a failed search or a broken file, and gives the answer when it cannot be saved', async () => {
  save('S1');
  await expect(searchOnce(root, 'S1', async () => { throw new Error('API'); })).rejects.toThrow('API');
  fs.writeFileSync(path.join(root, 'S1', 'source-web.json'), '{"candi');
  expect((await searchOnce(root, 'S1', async () => found(2))).costUsd).toBe(2);
  expect(JSON.parse(fs.readFileSync(path.join(root, 'S1', 'source-web.json'), 'utf8')).costUsd).toBe(2);
  expect((await searchOnce(root, 'unknown', async () => found(3))).costUsd).toBe(3);
});
