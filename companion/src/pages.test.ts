import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { savePage } from './pages.ts';

it('keeps the newest pages, under a name that stays in the folder', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pages-'));
  for (const name of ['first', '4012345678 public 200', '../../out']) {
    savePage(name, `<p>${name}</p>`, dir, 2);
    await new Promise((r) => setTimeout(r, 3));
  }
  expect(fs.readdirSync(dir).sort().map((f) => f.replace(/^\d{17}_/, ''))).toEqual(['4012345678-public-200.html', '-out.html']);
  fs.rmSync(dir, { recursive: true });
});
