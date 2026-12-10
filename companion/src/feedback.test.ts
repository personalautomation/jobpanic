import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeReview } from './feedback.ts';

describe('the review of the disagreements with the model', () => {
  it('writes them beside the sessions, with the folder of each analysis that is saved', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'jp-feedback-'));
    const sessions = path.join(root, 'sessions');
    fs.mkdirSync(path.join(sessions, 'S1'), { recursive: true });
    fs.writeFileSync(path.join(sessions, 'S1', 'meta.json'), '{}');
    const item = { id: 'C1', title: 'PM', company: 'Acme', field: 'score', label: 'Скоринг', value: 78, preset: 'Этот фактор не влияет', quote: '−5: East Coast hours', comment: 'Hours do not matter', at: '2026-12-10T10:00:00Z' };
    const dir = writeReview(sessions, [item, { ...item, id: 'gone', at: '2026-12-10T11:00:00Z' }, { junk: 1 }], (id) => (id === 'C1' ? path.join(sessions, 'S1') : undefined), new Date(2026, 11, 10, 15, 4, 5));
    expect(dir).toBe(path.join(root, 'feedback', '2026-12-10_150405'));
    const rows = JSON.parse(fs.readFileSync(path.join(dir, 'feedback.json'), 'utf8'));
    expect(rows).toHaveLength(2);
    expect(rows[0].session).toContain('S1');
    expect(rows[1].session).toBeUndefined();
    const md = fs.readFileSync(path.join(dir, 'feedback.md'), 'utf8');
    expect(md).toContain('> −5: East Coast hours');
    expect(md).toContain('не найдена (id gone)');
    expect(md).toContain('Поле: Скоринг (score, скоринг 78)');
    expect(md).toContain('Готовый ответ: Этот фактор не влияет');
  });

  it('refuses an empty list', () => {
    expect(() => writeReview(os.tmpdir(), [], () => undefined)).toThrow();
  });
});
