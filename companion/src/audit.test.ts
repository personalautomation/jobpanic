import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';
import { audit, oldAuditFile, readAudit } from './audit.ts';

it('reads Gmail’s old journal first, as Gmail’s, then the shared one, and skips a damaged line', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'audit-'));
  fs.mkdirSync(path.dirname(oldAuditFile(root)), { recursive: true });
  fs.writeFileSync(oldAuditFile(root), `${JSON.stringify({ at: '2026-11-01T10:00:00Z', action: 'trash', ok: true })}\n{"at": "cut`);
  audit(root, 'gmail', [{ at: '2026-12-01T10:00:00Z', action: 'label', label: 'B Work', ok: true }]);
  audit(root, 'gmail', []);
  expect(readAudit(root)).toEqual([
    { at: '2026-11-01T10:00:00Z', action: 'trash', ok: true, channel: 'gmail' },
    { at: '2026-12-01T10:00:00Z', action: 'label', label: 'B Work', ok: true, channel: 'gmail' },
  ]);
  expect(fs.readFileSync(oldAuditFile(root), 'utf8')).not.toContain('B Work');
});
