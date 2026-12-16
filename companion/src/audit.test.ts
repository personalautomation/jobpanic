import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { audit, importAudit, readAudit } from './audit.ts';

it('reads in Gmail’s old journal first, as Gmail’s, then the shared one, skips a damaged line, and adds to it', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
  fs.mkdirSync(path.join(root, 'mail'));
  fs.writeFileSync(path.join(root, 'mail', 'audit.jsonl'), `${JSON.stringify({ at: '2026-11-01T10:00:00Z', action: 'trash', ok: true })}\n{"at": "cut`);
  fs.writeFileSync(path.join(root, 'audit.jsonl'), `${JSON.stringify({ at: '2026-11-02T10:00:00Z', action: 'label', label: 'A', ok: true, channel: 'gmail' })}\n`);
  importAudit(root);
  audit(root, 'gmail', [{ at: '2026-12-01T10:00:00Z', action: 'label', label: 'B Work', ok: true }]);
  audit(root, 'gmail', []);
  expect(readAudit(root)).toEqual([
    { at: '2026-11-01T10:00:00Z', action: 'trash', ok: true, channel: 'gmail' },
    { at: '2026-11-02T10:00:00Z', action: 'label', label: 'A', ok: true, channel: 'gmail' },
    { at: '2026-12-01T10:00:00Z', action: 'label', label: 'B Work', ok: true, channel: 'gmail' },
  ]);
  expect(fs.existsSync(path.join(root, 'audit.jsonl'))).toBe(false);
  expect(fs.existsSync(path.join(root, 'mail', 'audit.jsonl'))).toBe(false);
});
