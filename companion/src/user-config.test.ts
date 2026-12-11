import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { config, setConfig } from '../../shared/config.ts';
import { DEFAULT_CONFIG } from '../../shared/default-config.ts';

const m = vi.hoisted(() => ({ root: '' }));
vi.mock('./saved-settings.ts', () => ({ savedSettings: () => ({ rootDir: m.root }) }));
const { configFile, firstConfig, offerUserConfig, useUserConfig } = await import('./user-config.ts');

beforeEach(() => (m.root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-config-'))));
// As after a start: the one in effect before (the module sets it when loaded).
afterEach(() => (fs.rmSync(m.root, { recursive: true, force: true }), setConfig(firstConfig())));

it('the first one is made from the rules in effect: the user\'s profile (.local) and the fit rules', () => {
  const c = useUserConfig();
  expect(configFile()).toBe(path.join(m.root, 'config', 'jobpanic.json'));
  const disk = JSON.parse(fs.readFileSync(configFile(), 'utf8'));
  expect(disk).toEqual(c);
  const local = path.join(import.meta.dirname, '..', '..', 'rules', 'profile.local.md');
  const profile = fs.readFileSync(fs.existsSync(local) ? local : path.join(import.meta.dirname, '..', '..', 'rules', 'profile.md'), 'utf8');
  expect(c.profile).toBe(profile);
  expect(c.fit).toContain('mine');
  expect(c.filters.map((f) => f.id)).toEqual(['q1', 'q2', 'q3', 'qs']);
});

it('reads an edit of the file; keeps the browser\'s copy only when it is newer', () => {
  useUserConfig();
  fs.writeFileSync(configFile(), JSON.stringify({ ...config(), gmailLabel: 'Jobs', changedAt: '2026-12-11T10:00:00Z' }));
  fs.utimesSync(configFile(), new Date(), new Date(Date.now() + 5000));
  expect(useUserConfig().gmailLabel).toBe('Jobs');
  expect(offerUserConfig({ ...config(), gmailLabel: 'Old', changedAt: '2026-12-10T10:00:00Z' }).gmailLabel).toBe('Jobs');
  expect(offerUserConfig({ ...config(), gmailLabel: 'New', changedAt: '2026-12-12T10:00:00Z' }).gmailLabel).toBe('New');
  expect(JSON.parse(fs.readFileSync(configFile(), 'utf8')).gmailLabel).toBe('New');
  expect(offerUserConfig({ broken: true }).gmailLabel).toBe('New');
});

it('a root folder that is not there (the Windows disk) is not made: the one in effect stays', () => {
  m.root = path.join(m.root, 'missing', 'JobPanic');
  expect(useUserConfig()).toBe(config());
  expect(fs.existsSync(configFile())).toBe(false);
});

it('a broken file keeps what was in effect before, with the profile; a failed first write fails no request', () => {
  fs.mkdirSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(configFile(), '{ "version": 1, }');
  expect(useUserConfig().profile).not.toBe('');
  fs.rmSync(path.dirname(configFile()), { recursive: true });
  fs.writeFileSync(path.dirname(configFile()), 'a file where the folder should be');
  expect(() => useUserConfig()).not.toThrow();
});
