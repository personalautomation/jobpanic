// The audit page of the dashboard: everything the extension did in Gmail (the trash, the label «B Work»), from
// the audit journal (audit.ts), and what is linked where (letters, addresses, the user's no's), to check it.
// What was done before the journal existed is made from what was saved: the trash time of each letter in
// application.json and in the letters taken away, the labels of the last check's report.
import { type AuditEntry, type AuditLetter, type MailAudit, type MailBrief, HIRIFY_BOT_URL, gmailUrl, inTelegram, trashWanted } from '../../shared/mail.ts';
import { scanApplications } from './applications.ts';
import { readAudit } from './audit.ts';
import { briefly, knownMailbox, readState, unknownLetter, vacancyOf } from './mail-state.ts';
import { DEFAULT_CONFIG } from '../../shared/default-config.ts';

const isTime = (t?: string) => !!t && t !== 'wanted';
const vacancy = ({ application, company, title }: AuditLetter) => ({ application, company, title });

export function mailAudit(rootDir: string): MailAudit {
  const { apps } = scanApplications(rootDir);
  const state = readState(rootDir);
  const journal = readAudit(rootDir); // every channel: Telegram's sendings are shown with Gmail's changes
  const journaled = new Set(journal.flatMap((e) => (e.ok && e.letter ? [`${e.action} ${e.letter.id}`] : [])));
  const done = (action: AuditEntry['action'], id: string) => journaled.has(`${action} ${id}`);

  const letters: AuditLetter[] = apps.flatMap((ref) => (ref.app.mail ?? []).map((letter) => ({ ...vacancyOf(ref), status: ref.app.status, letter })));
  const restored: AuditEntry[] = [
    ...letters.filter((l) => isTime(l.letter.trash) && !done('trash', l.letter.id)).map((l): AuditEntry => ({
      at: l.letter.trash!, action: 'trash', ok: true, letter: briefly(l.letter), vacancy: vacancy(l), restored: true, channel: 'gmail',
    })),
    ...(state.unlinked ?? []).filter((m) => isTime(m.trash) && !done('trash', m.id)).map((m): AuditEntry => ({ at: m.trash!, action: 'trash', ok: true, letter: briefly(m), restored: true, channel: 'gmail' })),
    ...(state.report?.labeledLetters ?? []).filter((m) => !done('label', m.id)).map((m): AuditEntry => {
      const l = letters.find((x) => x.letter.id === m.id);
      // The label then put, not the one named now (another name is another label).
      return { at: state.report!.at, action: 'label', label: state.workLabelName ?? DEFAULT_CONFIG.gmailLabel, ok: true, letter: m, ...(l && { vacancy: vacancy(l) }), restored: true, channel: 'gmail' };
    }),
  ];
  const saved = new Map(letters.map((l) => [l.letter.id, briefly(l.letter)]));
  const label = (state.toLabel ?? []).map((x): MailBrief => (typeof x !== 'string' ? x : (saved.get(x) ?? unknownLetter(x))));
  // In the user's mailbox (the one the mail check keeps, else the saved letters' links'): account 0 of the browser may be another one.
  const own = knownMailbox(state, letters.map((l) => l.letter.url));
  const refused = (state.refused ?? []).flatMap((p) => {
    const [threadId = '', id = ''] = p.split(' ');
    const ref = apps.find((a) => a.app.sessionIds.includes(id));
    return ref ? [{ ...vacancyOf(ref), threadId, url: inTelegram(threadId) ? HIRIFY_BOT_URL : gmailUrl(own, `all/${threadId}`) }] : [];
  });
  return {
    since: journal[0]?.at,
    events: [...journal, ...restored].sort((a, b) => b.at.localeCompare(a.at)),
    waiting: { trash: letters.filter((l) => trashWanted(l.letter)), label, loose: (state.trashLoose ?? []).map(briefly) },
    letters: letters.sort((a, b) => b.letter.date.localeCompare(a.letter.date)),
    emails: apps.filter((a) => a.app.emails?.length).map((a) => ({ ...vacancyOf(a), emails: a.app.emails! })),
    unlinked: [...(state.unlinked ?? [])].sort((a, b) => b.date.localeCompare(a.date)),
    refused,
  };
}
