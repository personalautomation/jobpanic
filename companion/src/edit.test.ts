import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import type { PostProcessed } from '../../shared/analysis.ts';
import { type Application, readApplication, setVacancyText, vacancyText, writeApplication } from './applications.ts';
import { editVacancy, withDescription } from './edit.ts';
import { emailContacts, userEmails } from './mail-draft.ts';
import { addLetterEmails } from './mail-save.ts';
import { addEmails } from './mail-contacts.ts';
import { vacancyLinks } from '../../shared/urls.ts';
import { addressKey } from '../../shared/mail-address.ts';
import { telegramContacts } from './telegram-send.ts';

let root: string;
let folder: string;
const ref = () => ({ folder, app: readApplication(folder)! });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'edit-'));
  folder = path.join(root, 'Acme (PM) 2026-12-02 1000');
  fs.mkdirSync(folder);
  writeApplication(folder, { createdAt: '', company: 'Acme', title: 'PM', position: 'PM', urls: ['https://acme.com/jobs/1'], sessionIds: ['s1'], cvFile: '', status: 'prepared', emails: [{ address: 'hr@acme.com', source: 'vacancy' }] } as unknown as Application);
  setVacancyText(folder, '# PM\n\nAcme\n\nURL: https://acme.com/jobs/1\n\n## Шапка\n\nhead\n\n## Описание\n\nold text\n');
});

it('changes the data and the text, keeping the head of it', () => {
  const app = editVacancy(ref(), path.join(root, 'sessions'), { company: ' Acme  Corp ', title: 'Senior PM', urls: ['https://acme.com/jobs/1', ' https://other.com/x ', ''], description: 'new text' });
  expect(app).toMatchObject({ company: 'Acme Corp', title: 'Senior PM', position: 'PM', urls: ['https://acme.com/jobs/1', 'https://other.com/x'] });
  expect(vacancyText(folder)).toBe('# PM\n\nAcme\n\nURL: https://acme.com/jobs/1\n\n## Шапка\n\nhead\n\n## Описание\n\nnew text\n');
  expect(withDescription(null, 'x', { title: 'T', company: 'C', urls: [] })).toBe('# T\n\nC\n\nURL: \n\n## Описание\n\nx\n');
});

it('keeps the other names of the company, the location and the main link picked by hand', () => {
  const sessions = path.join(root, 'sessions');
  const app = editVacancy(ref(), sessions, { companies: [' alteos.com ', '', 'Alteos', 'Alteos'], location: ' Berlin ', urls: ['https://acme.com/jobs/1', 'https://other.com/x'], mainUrl: 'https://other.com/x' });
  expect(app).toMatchObject({ company: 'Acme', companies: ['alteos.com', 'Alteos'], location: 'Berlin', pickedUrl: 'https://other.com/x', mainUrl: { url: 'https://acme.com/jobs/1', why: 'first' } });
  expect(vacancyLinks(app)[0]).toBe('https://other.com/x');
  expect(editVacancy(ref(), sessions, { urls: ['https://acme.com/jobs/1', 'https://other.com/x', 'https://acme.com/jobs/2'] }).pickedUrl).toBe('https://other.com/x');
  expect(editVacancy(ref(), sessions, { urls: ['https://acme.com/jobs/1'] }).pickedUrl).toBeUndefined();
  editVacancy(ref(), sessions, { urls: ['https://acme.com/jobs/1', 'https://acme.com/jobs/2'], mainUrl: 'https://acme.com/jobs/2' });
  expect(editVacancy(ref(), sessions, { mainUrl: '' }).pickedUrl).toBeUndefined();
  expect(() => editVacancy(ref(), sessions, { mainUrl: 'https://nowhere.com/' })).toThrow();
  expect(() => editVacancy(ref(), sessions, { companies: ['Our client'] })).toThrow(/Our client/);
  expect(() => editVacancy(ref(), sessions, { companies: ['https://boards.greenhouse.io/acme'] })).toThrow(/greenhouse/);
  expect(() => editVacancy(ref(), sessions, { companies: ['hirify.me/jobs/1'] })).toThrow(/hirify/);
  expect(editVacancy(ref(), sessions, { companies: ['www.alteos.com', 'J.P.Morgan', 'visma.no'] }).companies).toEqual(['alteos.com', 'J.P.Morgan', 'visma.no']);
  expect(editVacancy(ref(), sessions, { companies: [] }).companies).toBeUndefined();
});

it('links and unlinks addresses, Telegram contacts and chats; those linked are offered for the application', () => {
  const app = editVacancy(ref(), '', { emails: ['jobs@acme.com', 'hr@acme.com'], telegram: ['@anna_hr', 't.me/Anna_HR', 'acme_jobs'], chats: [{ chatId: 5, title: 'Anna', chat: 'private' }] });
  expect(app.emails).toEqual([{ address: 'hr@acme.com', source: 'vacancy' }, { address: 'jobs@acme.com', source: 'user' }]);
  expect(app.telegram).toEqual({ contacts: ['anna_hr', 'acme_jobs'], chats: [{ chatId: 5, title: 'Anna', chat: 'private' }] });
  const p = { result: { vacancy: { title: 'PM' }, contacts: [] } } as unknown as PostProcessed;
  expect(emailContacts(p, '', userEmails(app)).map((c) => c.address)).toEqual(['jobs@acme.com']);
  expect(telegramContacts(p, '', app).map((c) => c.username)).toEqual(['anna_hr', 'acme_jobs']);
  expect(editVacancy(ref(), '', { emails: [] }).emails).toEqual([]);
});

it('keeps every address in lower case and refuses a shared one whatever its case', () => {
  expect(addressKey('Jane.Doe@Acme.COM')).toBe('janedoe@acme.com');
  expect(() => editVacancy(ref(), '', { emails: ['No-Reply@Acme.com'] })).toThrow(/no-reply/);
  expect(() => editVacancy(ref(), '', { emails: ['x@Greenhouse-Mail.io'] })).toThrow(/no-reply/);
  expect(addEmails([], 'Write to HR@Acme.com', 'vacancy', [])).toEqual([{ address: 'hr@acme.com', source: 'vacancy' }]);
  expect(addEmails([], 'Write to hr (at) acme.com', 'vacancy', []).map((e) => e.address)).toEqual(['hr@acme.com']);
  expect(addEmails([], 'Email addressme.self@gmail.comPhone, HR@Acme.com, cecilia@gmail.com, techjobs@acme.com, x@gmail.com.br', 'letter', ['meself@gmail.com', 'ilia@gmail.com', 'jobs@acme.com', 'x@gmail.com']).map((e) => e.address)).toEqual(['hr@acme.com', 'cecilia@gmail.com', 'techjobs@acme.com', 'x@gmail.com.br']); // the user's, glued to the words around it
});

it('remembers an unlinked address, so that a letter or the text never brings it back, until it is linked again', () => {
  const app = editVacancy(ref(), '', { emails: [] });
  expect(app.emailsRemoved).toEqual(['hr@acme.com']);
  addLetterEmails(app, ['From: HR@acme.com, new@acme.com'], []);
  expect(app.emails?.map((e) => e.address)).toEqual(['new@acme.com']);
  expect(editVacancy(ref(), '', { emails: ['HR@Acme.com'] })).toMatchObject({ emails: [{ address: 'hr@acme.com', source: 'user' }] });
  expect(readApplication(folder)!.emailsRemoved).toBeUndefined();
});

it('refuses a wrong value before writing anything', () => {
  for (const e of [{ company: ' ' }, { urls: ['acme.com'] }, { emails: ['nope'] }, { emails: ['no-reply@acme.com'] }, { emails: ['x@greenhouse-mail.io'] }, { telegram: ['t.me/+invite'] }, { chats: [{ chatId: 1, title: 'x', chat: 'unknown' as never }] }])
    expect(() => editVacancy(ref(), '', { ...e, description: 'changed' })).toThrow();
  expect(vacancyText(folder)).toContain('old text');
});
