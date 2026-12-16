// The audit journal: every change the extension makes in an outside service (Gmail, Telegram, Hirify), done, failed or
// refused, a row each of the database's `audit` (store.ts), which only takes new ones (triggers refuse a change or a
// deletion). Before it, the lines were in <root>/audit.jsonl and, before that was shared, <root>/mail/audit.jsonl (all of
// Gmail): read in at the start (`importAudit`), the older first.
import fs from 'node:fs';
import path from 'node:path';
import type { AuditChannel, AuditEntry } from '../../shared/mail.ts';
import { errorText } from '../../shared/problems.ts';
import { store, write } from './store.ts';
import { isMissing } from './vacancy-match.ts';

const add = (entries: (AuditEntry & { channel: AuditChannel })[]) =>
  write(() => {
    const insert = store().prepare('INSERT INTO audit (at, channel, body) VALUES (?, ?, ?)');
    for (const e of entries) insert.run(e.at ?? null, e.channel, JSON.stringify(e));
  });

/** A journal that cannot be written does not undo what the service did: only said. `_rootDir`: the root it belongs to. */
export function audit(_rootDir: string, channel: AuditChannel, entries: AuditEntry[]): void {
  if (!entries.length) return;
  try {
    add(entries.map((e) => ({ ...e, channel })));
  } catch (e) {
    console.warn(`audit: the journal was not written: ${errorText(e)}`);
  }
}

/** The journal's entries, the oldest first. */
export const readAudit = (_rootDir?: string): AuditEntry[] =>
  (store().prepare('SELECT body FROM audit ORDER BY n').all() as { body: string }[]).map((r) => JSON.parse(r.body));

/**
 * At the start: the journal's files of before the database read in, the older first, and removed. A damaged line (a write
 * cut off) is left out, the others stay.
 */
export function importAudit(rootDir: string): void {
  for (const file of [path.join(rootDir, 'mail', 'audit.jsonl'), path.join(rootDir, 'audit.jsonl')]) {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (!isMissing(e)) console.warn(`${path.basename(file)} not read in: ${(e as Error)?.name ?? 'error'}`);
      continue;
    }
    const entries = text.split('\n').flatMap((line) => {
      try {
        const e = JSON.parse(line) as AuditEntry & { channel?: AuditChannel };
        return [{ ...e, channel: e.channel ?? 'gmail' }];
      } catch {
        return [];
      }
    });
    add(entries);
    fs.rmSync(file);
  }
}
