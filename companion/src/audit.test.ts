import { expect, it } from 'vitest';
import { audit, readAudit } from './audit.ts';

it('adds to the journal, an empty change adding nothing', () => {
  audit('gmail', [{ at: '2026-12-01T10:00:00Z', action: 'label', label: 'B Work', ok: true }]);
  audit('gmail', []);
  expect(readAudit()).toEqual([{ at: '2026-12-01T10:00:00Z', action: 'label', label: 'B Work', ok: true, channel: 'gmail' }]);
});
