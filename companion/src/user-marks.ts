// The user's marks of vacancies without a folder: outcomes, interview rounds and Hirify's "Later", by the vacancy's keys.
// A row each (the user's decision, 2026-12-27; before, one document sent and replaced whole at every change). Not rows of
// `vacancy`: those are what letters are matched to, and hundreds of vacancies the user refused must not be. The browser
// sends what it changed and gets what changed since it last asked (the extension's lib/user-data.ts).
import type { UserMark, UserMarks, UserMarksAnswer } from '../../shared/marks.ts';
import { readDoc, store, write } from './store.ts';

type Row = { key: string; what: UserMark['what']; at: string; value: string | null };
const markOf = (r: Row): UserMark => ({ ...r, value: r.value === null ? null : JSON.parse(r.value) });

/** Applies the changes (of one mark the later wins) and gives the rows changed after `since`. */
export function syncUserMarks(changes: UserMark[], since = 0): UserMarksAnswer {
  return write(() => {
    const d = store();
    const last = () => (d.prepare('SELECT coalesce(max(seq), 0) AS n FROM user_mark').get() as { n: number }).n;
    const put = d.prepare(`INSERT INTO user_mark (key, what, at, value, seq) VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (key, what) DO UPDATE SET at = excluded.at, value = excluded.value, seq = excluded.seq WHERE excluded.at >= at AND (excluded.at <> at OR excluded.value IS NOT value)`);
    let n = last();
    for (const m of changes) put.run(m.key, m.what, m.at, m.value === null ? null : JSON.stringify(m.value), ++n);
    const rows = d.prepare('SELECT key, what, at, value FROM user_mark WHERE seq > ? ORDER BY seq').all(since) as Row[];
    return { rows: rows.map(markOf), seq: last(), from: readDoc<string>('user-marks-from') ?? '' };
  });
}

/** All of them in effect. */
export function userMarks(): UserMarks {
  const out: UserMarks = { outcomes: {}, rounds: {}, later: {} };
  for (const r of store().prepare('SELECT key, what, at, value FROM user_mark WHERE value IS NOT NULL').all() as Row[]) (out[r.what] as Record<string, unknown>)[r.key] = JSON.parse(r.value!);
  return out;
}
