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
  await applyOnHirify(root, '1581643-it-project-manager-igaming', ' Добрый день. ', 'IT Project Manager');
  expect(calls[0]!.url).toBe('https://api.hirify.me/api/agent/vacancies/1581643-it-project-manager-igaming/apply');
  expect(calls[0]!.init).toMatchObject({ method: 'POST', body: JSON.stringify({ cover_letter: 'Добрый день.' }) });
  vi.stubGlobal('fetch', async () => new Response(JSON.stringify({ ok: false, error: { message: 'Already applied' } }), { status: 409 }));
  await expect(applyOnHirify(root, '1581643-it-project-manager-igaming', 'x', 'IT Project Manager')).rejects.toThrow(/409, Already applied/);
  expect(readAudit(root)).toMatchObject([
    { channel: 'hirify', action: 'send', ok: true, to: 'IT Project Manager', url: 'https://hirify.me/jobs/1581643-it-project-manager-igaming' },
    { channel: 'hirify', action: 'send', ok: false, error: expect.stringContaining('Already applied') },
  ]);
  await expect(applyOnHirify(root, '../keys', 'x', '')).rejects.toThrow();
});
