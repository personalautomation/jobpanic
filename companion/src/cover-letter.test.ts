import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import type { ApplicationRef } from './applications.ts';
import { COVER_FILE, folderLetter } from './cover-letter.ts';

it('writes the letter once into the folder, only when asked, and never over one there', async () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-cover-'));
  const ref = { folder, app: {} } as ApplicationRef;
  const write = vi.fn(async () => 'Hello');
  expect(await folderLetter(ref, null)).toBeNull();
  expect(await Promise.all([folderLetter(ref, write), folderLetter(ref, write)])).toEqual(['Hello', 'Hello']);
  expect(write).toHaveBeenCalledTimes(1);
  fs.writeFileSync(path.join(folder, COVER_FILE), 'edited');
  expect(await folderLetter(ref, write)).toBe('edited');
  expect(write).toHaveBeenCalledTimes(1);
});
