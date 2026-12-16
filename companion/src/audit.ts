// The audit journal: every change the extension makes in an outside service (Gmail, Telegram, Hirify), done, failed or
// refused, a row each of the database's `audit` (store.ts), which only takes new ones (triggers refuse a change or a
// deletion).
import type { AuditChannel, AuditEntry } from '../../shared/mail.ts';
import { errorText } from '../../shared/problems.ts';
import { store, write } from './store.ts';

const add = (entries: (AuditEntry & { channel: AuditChannel })[]) =>
  write(() => {
    const insert = store().prepare('INSERT INTO audit (at, channel, body) VALUES (?, ?, ?)');
    for (const e of entries) insert.run(e.at ?? null, e.channel, JSON.stringify(e));
  });

/** A journal that cannot be written does not undo what the service did: only said. */
export function audit(channel: AuditChannel, entries: AuditEntry[]): void {
  if (!entries.length) return;
  try {
    add(entries.map((e) => ({ ...e, channel })));
  } catch (e) {
    console.warn(`audit: the journal was not written: ${errorText(e)}`);
  }
}

/** The journal's entries, the oldest first. */
export const readAudit = (): AuditEntry[] =>
  (store().prepare('SELECT body FROM audit ORDER BY n').all() as { body: string }[]).map((r) => JSON.parse(r.body));
