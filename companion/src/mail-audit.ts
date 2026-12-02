// The audit page of the dashboard: everything the extension did in Gmail (the trash, the label «B Work»), from
// <root>/mail/audit.jsonl, and what is linked where (letters, addresses, the user's no's), to check it.
// What was done before the journal existed is made from what was saved: the trash time of each letter in
// application.json and in the letters taken away, the labels of the last check's report.
import fs from 'node:fs';
import { type AuditEntry, type AuditLetter, type MailAudit, type MailBrief, type ReportedApplication, gmailUrl } from '../../shared/mail.ts';
import { mailboxOf } from '../../shared/mail-address.ts';
import { type ApplicationRef, scanApplications, shownSession } from './applications.ts';
import { WORK_LABEL, auditFile, briefly, readState } from './mail.ts';
import { isMissing } from './vacancy-match.ts';

/** The journal's lines; a damaged one (a write cut off) is left out, the others stay. */
export function readAudit(rootDir: string): AuditEntry[] {
  let text: string;
  try {
    text = fs.readFileSync(auditFile(rootDir), 'utf8');
  } catch (e) {
    if (isMissing(e)) return [];
    throw e;
  }
  return text.split('\n').flatMap((line) => {
    if (!line.trim()) return [];
    try {
      return [JSON.parse(line) as AuditEntry];
    } catch {
      return [];
    }
  });
}

const vacancyOf = ({ app }: ApplicationRef): ReportedApplication => ({ application: shownSession(app), company: app.company, title: app.title });
const isTime = (t?: string) => !!t && t !== 'wanted';

export function mailAudit(rootDir: string): MailAudit {
  const { apps } = scanApplications(rootDir);
  const state = readState(rootDir);
  const journal = readAudit(rootDir);
  const done = (action: AuditEntry['action'], id: string) => journal.some((e) => e.ok && e.action === action && e.letter?.id === id);

  const letters: AuditLetter[] = apps.flatMap((ref) => (ref.app.mail ?? []).map((letter) => ({ ...vacancyOf(ref), status: ref.app.status, letter })));
  const restored: AuditEntry[] = [
    ...letters.filter((l) => isTime(l.letter.trash) && !done('trash', l.letter.id)).map((l): AuditEntry => ({
      at: l.letter.trash!, action: 'trash', ok: true, letter: briefly(l.letter), vacancy: { application: l.application, company: l.company, title: l.title }, restored: true,
    })),
    ...(state.unlinked ?? []).filter((m) => isTime(m.trash) && !done('trash', m.id)).map((m): AuditEntry => ({ at: m.trash!, action: 'trash', ok: true, letter: briefly(m), restored: true })),
    ...(state.report?.labeledLetters ?? []).filter((m) => !done('label', m.id)).map((m): AuditEntry => {
      const l = letters.find((x) => x.letter.id === m.id);
      return { at: state.report!.at, action: 'label', label: WORK_LABEL, ok: true, letter: m, ...(l && { vacancy: { application: l.application, company: l.company, title: l.title } }), restored: true };
    }),
  ];
  const saved = new Map(letters.map((l) => [l.letter.id, briefly(l.letter)]));
  const label = (state.toLabel ?? []).map((x): MailBrief => (typeof x !== 'string' ? x : (saved.get(x) ?? { id: x, url: '', date: '', from: '', subject: '', kind: 'other' })));
  // In the user's mailbox, as the saved letters' links are: account 0 of the browser may be another one.
  const own = mailboxOf(letters.map((l) => l.letter.url));
  const refused = (state.refused ?? []).flatMap((p) => {
    const [threadId = '', id = ''] = p.split(' ');
    const ref = apps.find((a) => a.app.sessionIds.includes(id));
    return ref ? [{ ...vacancyOf(ref), threadId, url: gmailUrl(own, `all/${threadId}`) }] : [];
  });
  return {
    since: journal[0]?.at,
    events: [...journal, ...restored].sort((a, b) => b.at.localeCompare(a.at)),
    waiting: { trash: letters.filter((l) => l.letter.trash === 'wanted'), label },
    letters: letters.sort((a, b) => b.letter.date.localeCompare(a.letter.date)),
    emails: apps.filter((a) => a.app.emails?.length).map((a) => ({ ...vacancyOf(a), emails: a.app.emails! })),
    unlinked: [...(state.unlinked ?? [])].sort((a, b) => b.date.localeCompare(a.date)),
    refused,
  };
}
