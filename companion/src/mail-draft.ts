// The application by e-mail: a Gmail draft, or (the user's decision, 2026-12-04: the text is shown, so the user can judge
// it) the letter sent at once. One to the vacancy's e-mail addresses the user ticked, with the resume attached and the
// user's Gmail signature, on the same "Send" button as Telegram (after "Принять все правки"). The text is made here from
// rules/email-message.json: nothing of the model's or the page's own words goes into it but the title and the link.
// Made, failed or refused, it is a line of the audit (channel gmail, draft or send). A draft marks nothing (the letter the
// user sends is found by the next mail check); a letter sent marks the application sent, as Telegram's does.
// A vacancy that is a letter offering a job (the queue of the Hirify window, the user's decision 2026-12-07) is answered in
// its thread, briefly (rules/email-reply.json): yes, interested, the analysis's short answers to the letter's questions
// (step D, `reply`: the one part written by the model), the resume.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { PostProcessed } from '../../shared/analysis.ts';
import { tr } from '../../shared/i18n.ts';
import { addressKey } from '../../shared/mail-address.ts';
import type { AuditEntry, MailOffer } from '../../shared/mail.ts';
import type { EmailContact, EmailDraft } from '../../shared/telegram.ts';
import { audit } from './audit.ts';
import { type Application, type ApplicationRef, readApplication, reportedOf, updateApplication } from './applications.ts';
import { ruleFile } from './config.ts';
import { type Gmail, type Returned, recipientsOf, unaskedLines } from './gmail.ts';
import { CLI_WORKDIR } from './llm.ts';
import { ownOf } from './mail-state.ts';
import { titleOf, vacancyFileText, vacancyLink } from './telegram-send.ts';

const ADDRESS = /^[^\s@<>()"',;:]+@[^\s@<>()"',;:]+\.[A-Za-z]{2,}$/;

/** The address written in the text as a whole address (not a part of a longer one). */
const inText = (text: string, address: string) =>
  new RegExp(`(?<![\\w.+-])${address.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]|\\.\\w)`, 'i').test(text);

/**
 * The e-mail addresses of the analysis to apply to (`apply`) that are in the vacancy's text: only those may be written to.
 * One given for something else (privacy requests, questions, press) is not offered, nor one the model was unsure about: the
 * user's decision (2026-12-08), a simple list over a missed recruiter, who is written to from Gmail by hand then.
 */
export function emailContacts(processed: PostProcessed, vacancyText: string, linked: string[] = [], removed: string[] = []): EmailContact[] {
  // Unlinked on the vacancy's page: not offered.
  const seen = new Set<string>(removed.map(addressKey));
  const isSeen = (a: string) => seen.has(addressKey(a));
  const see = (a: string) => seen.add(addressKey(a));
  const found = (processed.result.contacts ?? []).flatMap((c) => {
    const address = c.kind === 'email' && c.purpose === 'apply' ? c.value.trim().replace(/^mailto:/i, '').toLowerCase() : '';
    if (!ADDRESS.test(address) || isSeen(address) || !inText(vacancyText, address)) return [];
    see(address);
    return [{ address, quote: c.quote }];
  });
  // Linked by hand on the vacancy's page: the user's choice, for the application.
  const byHand = linked.map((a) => a.toLowerCase()).filter((a) => !isSeen(a) && see(a)).map((address) => ({ address, quote: tr('привязан вручную', 'linked by hand') }));
  return [...found, ...byHand];
}

/** The addresses the user linked to the vacancy by hand. */
export const userEmails = (app: Pick<Application, 'emails'>) => (app.emails ?? []).filter((e) => e.source === 'user').map((e) => e.address);

/**
 * The addresses the application may be written to (`emailContacts` of its folder's text), never the user's own: the mailbox the
 * mail check knows (`ownOf`), or named by its Gmail links (a recruiter's letter can quote the user's, with their address).
 */
export const vacancyEmails = (rootDir: string, processed: PostProcessed, vacancyText: string, app: Application, offer?: MailOffer): EmailContact[] =>
  emailContacts(processed, vacancyText, userEmails(app), [...(app.emailsRemoved ?? []), ...ownOf(rootDir, [...app.urls, ...(app.mail ?? []).map((m) => m.url), offer?.url ?? ''])]);

const escape = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Escaped text as Gmail's lines: a <div> each, an empty one a <br>. */
const toHtml = (escaped: string) => escaped.split('\n').map((l) => `<div>${l || '<br>'}</div>`).join('');

/** The template of a rules/*.json file in the vacancy's language (ISO 639-1), else English, else `fallback`. */
function templateFor<T>(file: string, processed: PostProcessed, fallback: T): T {
  let templates: Record<string, T> = {};
  try {
    templates = JSON.parse(fs.readFileSync(ruleFile(file), 'utf8'));
  } catch {}
  return templates[(processed.result.vacancy.language ?? '').toLowerCase().slice(0, 2)] ?? templates.en ?? fallback;
}

/** The reply to a letter offering a job: "Re:" its subject, yes, the short answers, the resume. */
export function replyLetter(processed: PostProcessed, offer: MailOffer): { subject: string; body: string; htmlBody: string } {
  const t = templateFor('email-reply.json', processed, 'Hello,\n\nYes, I am interested.{answers}\n\nPlease find my resume attached.');
  const answers = (processed.result.reply ?? '').trim();
  const body = t.replace('{answers}', () => (answers ? `\n\n${answers}` : ''));
  return { subject: /^re:/i.test(offer.subject) ? offer.subject : `Re: ${offer.subject}`, body, htmlBody: toHtml(escape(body)) };
}

/** Subject, plain body and HTML body in the vacancy's language; in the HTML the title links to the vacancy. */
export function draftLetter(processed: PostProcessed, url: string, given = ''): { subject: string; body: string; htmlBody: string } {
  const t = templateFor('email-message.json', processed, { subject: 'Application: {position}', body: 'Hello,\n\nI see you are looking for a {position}.\nPlease find my resume attached.' });
  const title = titleOf(processed, given);
  const link = url ? `<a href="${escape(url)}">${escape(title)}</a>` : escape(title);
  return {
    subject: t.subject.replace('{position}', () => title),
    body: t.body.replace('{position}', () => (url ? `${title} (${url})` : title)),
    htmlBody: toHtml(escape(t.body).replace('{position}', () => link)),
  };
}

const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

/**
 * Makes the Gmail draft to `to` (addresses, checked against the vacancy's contacts). The application must be accepted
 * and have its resume file. A refusal is audited and thrown; Gmail's failure is audited and thrown.
 */
/**
 * `send`: the letter goes out at once (send_message), else a draft (create_draft). `before`: once the checks passed (Word saves and
 * closes the resume). `offer`: the letter this analysis was made from (`offerAt` its own address), answered in its thread.
 */
export async function makeDraft(rootDir: string, ref: ApplicationRef, processed: PostProcessed, to: string[], gmail: Gmail, { now = () => new Date(), send = false, before, offer }: { now?: () => Date; send?: boolean; before?: () => Promise<void>; offer?: MailOffer } = {}): Promise<EmailDraft> {
  const action = send ? 'send' : 'draft';
  const app = readApplication(ref.folder);
  const wanted = [...new Set(to.map((a) => a.trim().toLowerCase()))];
  const line = (error?: string): AuditEntry => ({ at: now().toISOString(), action, ok: false, to: wanted.join(', '), ...(app && { vacancy: reportedOf(app), file: app.cvFile }), ...(error && { error }) });
  const refuse = (error: string): never => {
    audit(rootDir, 'gmail', [line(error)]);
    throw new Error(error);
  };
  if (!app) return refuse(tr('В папке вакансии нет application.json.', 'The vacancy folder has no application.json.'));
  if (!app.readyAt) return refuse(tr('Сначала нажмите «Принять все правки».', 'Press “Accept all changes” first.'));
  const file = app.cvFile && path.join(ref.folder, app.cvFile);
  if (!file || !fs.existsSync(file)) return refuse(tr('В папке вакансии нет резюме.', 'The vacancy folder has no resume.'));
  const known = new Set(vacancyEmails(rootDir, processed, vacancyFileText(ref.folder), app, offer).map((c) => c.address));
  const strangers = wanted.filter((a) => !known.has(a));
  if (!wanted.length || strangers.length) return refuse(tr(`Этих адресов нет среди адресов вакансии для отклика: ${strangers.join(', ')}`, `These addresses are not among the vacancy's addresses to apply to: ${strangers.join(', ')}`));
  // A letter cannot be taken back: one address gets it once (no draft to it either, the panel offers none).
  const sentTo = new Set((app.emailDrafts ?? []).filter((d) => d.sent).flatMap((d) => d.to.map((a) => a.toLowerCase())));
  const again = wanted.filter((a) => sentTo.has(a));
  if (again.length) return refuse(tr(`Письмо уже отправлено: ${again.join(', ')}`, `The letter was sent already: ${again.join(', ')}`));
  try {
    await before?.();
  } catch (e) {
    return refuse(e instanceof Error ? e.message : String(e));
  }

  const letter = offer ? replyLetter(processed, offer) : draftLetter(processed, vacancyLink(app), app.title);
  // Claude Code puts the file in by this reference when the call runs: its bytes never pass through the model. It attaches
  // only a file it may read, within its working folder (one on /mnt/c is refused, 2026-12-04): a copy there, for the call.
  const bytes = fs.readFileSync(file); // after `before`: what Word saved
  const sha = crypto.createHash('sha256').update(bytes).digest('hex');
  const copy = path.join(CLI_WORKDIR, 'attach', sha, app.cvFile);
  fs.mkdirSync(path.dirname(copy), { recursive: true });
  fs.writeFileSync(copy, bytes);
  const input = {
    to: wanted,
    subject: letter.subject,
    body: letter.body,
    htmlBody: letter.htmlBody,
    includeSignature: true,
    ...(offer && { replyToMessageId: offer.messageId }),
    attachments: [{ content: `sha256:${sha}:${copy}`, filename: app.cvFile, mimeType: DOCX }],
  };
  // One draft is asked for, so every create_draft call of the run is it, whatever the model retyped (the user's decision):
  // the one that made a draft, journaled with the recipients it really used; any other is journaled as unasked.
  let returned: Returned | undefined;
  let recipients = wanted;
  try {
    const run = await gmail(send ? 'send_message' : 'create_draft', [input]);
    const calls = [...run.results.flatMap((result) => ('data' in result ? [{ input: input as unknown, result }] : [])), ...(run.unasked ?? [])];
    const made = calls.find((c) => 'data' in c.result && typeof c.result.data === 'object' && c.result.data?.id) ?? calls[0];
    returned = made?.result ?? run.results[0];
    if (made) recipients = recipientsOf(made.input).map((a) => a.toLowerCase());
    audit(rootDir, 'gmail', unaskedLines({ ...run, unasked: calls.filter((c) => c !== made) }, action, now().toISOString()).map((l) => ({ ...l, vacancy: reportedOf(app), file: app.cvFile })));
  } catch (e) {
    returned = { error: e instanceof Error ? e.message : String(e) };
  } finally {
    fs.rmSync(path.dirname(copy), { recursive: true, force: true });
  }
  // The connector answers with the draft (id, viewUrl); a note instead is journaled as it is, as a failure.
  const data = returned && 'data' in returned && typeof returned.data === 'object' ? (returned.data as { id?: string; viewUrl?: string }) : null;
  if (!data?.id) {
    const note = returned && 'data' in returned && typeof returned.data === 'string' ? returned.data.slice(0, 300) : '';
    const error = returned && 'error' in returned ? returned.error : note ? tr(`Gmail ответил без ${send ? 'письма' : 'черновика'}: ${note}`, `Gmail answered without a ${send ? 'letter' : 'draft'}: ${note}`) : tr(`Gmail не вернул ${send ? 'письмо' : 'черновик'}.`, `Gmail returned no ${send ? 'letter' : 'draft'}.`);
    audit(rootDir, 'gmail', [line(error)]);
    throw new Error(error);
  }
  const draft: EmailDraft = { to: recipients, draftId: data.id, url: data.viewUrl ?? '', at: now().toISOString(), ...(send && { sent: true as const }) };
  audit(rootDir, 'gmail', [{ ...line(), at: draft.at, ok: true, url: draft.url, to: recipients.join(', ') }]);
  try {
    updateApplication(ref.folder, (a) => {
      a.emailDrafts = [...(a.emailDrafts ?? []), draft];
    });
  } catch {} // the draft is in Gmail and in the audit; the list in the folder only shows it again
  return draft;
}
