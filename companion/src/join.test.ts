import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { readApplication } from './applications.ts';
import { addAddress } from './join.ts';

let root: string;
beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-join-'))));
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

it('"Дубль" of a repeat adds the page to the vacancy\'s addresses once, the main link made again', () => {
  const folder = path.join(root, 'Acme (PM)');
  fs.mkdirSync(folder);
  const LI = 'https://www.linkedin.com/jobs/view/111';
  fs.writeFileSync(path.join(folder, 'application.json'), JSON.stringify({ company: 'Acme', title: 'PM', status: 'prepared', urls: [LI], sessionIds: [] }));
  const ref = { folder, app: readApplication(folder)! };
  const HIRIFY = 'https://hirify.me/jobs/1360808-senior-engineering-manager';
  expect(addAddress(ref, `${HIRIFY}?utm_source=telegram`, path.join(root, 'sessions')).urls).toEqual([LI, HIRIFY]);
  expect(addAddress(ref, HIRIFY, path.join(root, 'sessions')).urls).toEqual([LI, HIRIFY]);
  expect(readApplication(folder)!.mainUrl).toEqual({ url: LI, why: 'first' });
});
