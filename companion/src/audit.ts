// The audit journal: every change the extension makes in an outside service (Gmail; Telegram to come), done, failed or
// refused, one line each in <root>/audit.jsonl. Only added to, never rewritten. The lines written before it was shared
// are in <root>/mail/audit.jsonl (all of Gmail); they are read first.
import fs from 'node:fs';
import path from 'node:path';
import type { AuditChannel, AuditEntry } from '../../shared/mail.ts';
import { errorText } from '../../shared/problems.ts';
import { isMissing } from './vacancy-match.ts';

export const auditFile = (rootDir: string) => path.join(rootDir, 'audit.jsonl');
/** Gmail's journal before it was shared: read, never written. */
export const oldAuditFile = (rootDir: string) => path.join(rootDir, 'mail', 'audit.jsonl');

/** A journal that cannot be written does not undo what the service did: only said. */
export function audit(rootDir: string, channel: AuditChannel, entries: AuditEntry[]): void {
  if (!entries.length) return;
  try {
    fs.mkdirSync(rootDir, { recursive: true });
    fs.appendFileSync(auditFile(rootDir), entries.map((e) => `${JSON.stringify({ ...e, channel })}\n`).join(''));
  } catch (e) {
    console.warn(`audit: the journal was not written: ${errorText(e)}`);
  }
}

/** The journal's lines, the oldest first; a damaged one (a write cut off) is left out, the others stay. */
export function readAudit(rootDir: string): AuditEntry[] {
  return [oldAuditFile(rootDir), auditFile(rootDir)].flatMap((file) => {
    let text: string;
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (e) {
      if (isMissing(e)) return [];
      throw e;
    }
    return text.split('\n').flatMap((line) => {
      if (!line.trim()) return [];
      try {
        const e = JSON.parse(line) as AuditEntry;
        return [{ ...e, channel: e.channel ?? 'gmail' }];
      } catch {
        return [];
      }
    });
  });
}
