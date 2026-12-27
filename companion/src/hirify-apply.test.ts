import { profileFor } from '../../shared/hirify.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

vi.mock('./saved-settings.ts', () => ({ savedSettings: () => ({ hirifyKey: 'k' }) }));
const { applyOnHirify } = await import('./hirify-apply.ts');
const { readAudit } = await import('./audit.ts');

let root = '';
beforeEach(() => void (root = fs.mkdtempSync(path.join(os.tmpdir(), 'hirify-apply-'))));
afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(root, { recursive: true, force: true });
});

it('applies with the letter the user read, and journals it, done or refused with Hirify\'s reason', async () => {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: RequestInit) => (calls.push({ url, init }), new Response(JSON.stringify({ ok: true, data: {} }))));
  await applyOnHirify('1581643-it-project-manager-igaming', ' Добрый день. ', 'IT Project Manager', 2);
  expect(calls[0]!.url).toBe('https://api.hirify.me/api/agent/vacancies/1581643-it-project-manager-igaming/apply');
  expect(calls[0]!.init).toMatchObject({ method: 'POST', body: JSON.stringify({ profile_id: 2, cover_letter: 'Добрый день.' }) });
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: false, error: { message: 'Already applied' } }), { status: 409 }));
  await expect(applyOnHirify('1581643-it-project-manager-igaming', 'x', 'IT Project Manager', 2)).rejects.toThrow(/409, Already applied/);
  expect(readAudit()).toMatchObject([
    { channel: 'hirify', action: 'send', ok: true, to: 'IT Project Manager', url: 'https://hirify.me/jobs/1581643-it-project-manager-igaming' },
    { channel: 'hirify', action: 'send', ok: false, error: expect.stringContaining('Already applied') },
  ]);
  await expect(applyOnHirify('../keys', 'x', '', 2)).rejects.toThrow();
  await expect(applyOnHirify('1581643-it-project-manager-igaming', 'x', '', NaN)).rejects.toThrow(/профиль/);
  expect(readAudit()).toHaveLength(2);
});

it('takes the profile of the resume it goes with, PM or Dir; none when the titles do not tell', () => {
  const pm = { id: 1, title: 'Senior Program Manager / Project Manager / Delivery Manager / Head of PMO' };
  const dir = { id: 2, title: 'Head of PMO' };
  expect([profileFor([pm, dir], true), profileFor([pm, dir], false)]).toEqual([pm, dir]);
  expect(profileFor([dir], true)).toBe(dir);
  expect(profileFor([pm, { ...pm, id: 3 }], true)).toBeUndefined();
});
