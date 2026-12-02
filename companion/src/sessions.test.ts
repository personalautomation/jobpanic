import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { listSessions, saveSession, sessionDir } from './sessions.ts';
import { savedSessions } from './vacancy-match.ts';

let root: string;
beforeEach(() => (root = fs.mkdtempSync(path.join(os.tmpdir(), 'aa-sessions-'))));
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

const page = { url: 'https://a.com/1', pageTitle: '', title: 'PM', company: 'Acme', header: '', description: 'text', source: 'page' as const };
const save = () =>
  saveSession({ sessionsDir: root, page, system: '', user: '', provider: 'api', model: 'm', durationMs: 0, raw: { a: 1 }, clientId: 'client-1', at: new Date(0) });

it('does not take a half-written session for a saved one, and writes over it', () => {
  const copy = vi.spyOn(fs, 'copyFileSync').mockImplementation(() => {
    throw new Error('disk full');
  });
  expect(save).toThrow('disk full');
  const [id] = fs.readdirSync(root);
  expect(fs.existsSync(path.join(root, id!, 'response.json'))).toBe(true);
  expect(savedSessions(root)).toEqual([]);
  expect(listSessions(root)).toEqual([]);
  expect(() => sessionDir(root, id!)).toThrow();

  copy.mockRestore();
  // meta.json appears whole or not at all.
  const rename = vi.spyOn(fs, 'renameSync').mockImplementation(() => {
    throw new Error('power lost');
  });
  expect(save).toThrow('power lost');
  expect(fs.existsSync(path.join(root, id!, 'meta.json'))).toBe(false);
  expect(savedSessions(root)).toEqual([]);
  rename.mockRestore();

  expect(save().id).toBe(id);
  expect(savedSessions(root)).toMatchObject([{ id, clientId: 'client-1' }]);
  expect(fs.readdirSync(path.join(root, id!))).not.toContain('meta.json.tmp');
  expect(save().id).toBe(`${id}_2`); // a complete one is never written over
});
