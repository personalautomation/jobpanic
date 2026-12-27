import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { applyNext, nextBuild } from './extension-update.ts';

it('a new build waits beside the running one and takes its place when asked', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-update-'));
  const put = (dir: string, files: Record<string, string>) => {
    for (const [f, text] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(root, dir, f)), { recursive: true });
      fs.writeFileSync(path.join(root, dir, f), text);
    }
  };
  put('extension', { 'build.json': '{"buildId":"1"}', 'background.js': 'old', 'chunks/a-1.js': 'old' });
  expect(nextBuild(root, '1')).toBeNull();
  put('extension-next', { 'build.json': '{"buildId":"2"}', 'background.js': 'new', 'chunks/a-2.js': 'new' });
  expect(nextBuild(root, '1')).toEqual({ buildId: '2' });
  put('extension', { 'build.json': '{"buildId":"3"}' });
  expect(nextBuild(root, '3')).toBeNull(); // an older one is no update
  put('extension', { 'build.json': '{"buildId":"1"}' });
  // Another folder's extension (the test Chrome) is offered nothing and changes nothing.
  expect(applyNext(root, 'other')).toBe(false);
  expect(fs.readFileSync(path.join(root, 'extension/background.js'), 'utf8')).toBe('old');

  expect(applyNext(root, '1')).toBe(true);
  expect(fs.readdirSync(path.join(root, 'extension'), { recursive: true }).sort()).toEqual(['background.js', 'build.json', 'chunks', path.join('chunks', 'a-2.js')]);
  expect(fs.readFileSync(path.join(root, 'extension/background.js'), 'utf8')).toBe('new');
  expect(fs.existsSync(path.join(root, 'extension-next'))).toBe(false);
  expect(applyNext(root, '2')).toBe(false);
  fs.rmSync(root, { recursive: true });
});
