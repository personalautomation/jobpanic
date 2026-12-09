import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import type { PostProcessed, VacancyContact } from '../../shared/analysis.ts';
import { telegramUsername } from '../../shared/telegram.ts';
import { type Application, readApplication, writeApplication } from './applications.ts';
import { readAudit } from './audit.ts';
import { editVacancy } from './edit.ts';
import { type TelegramSender, TelegramUnconfirmed, autoTelegram, caption, sendApplication, telegramContacts } from './telegram-send.ts';

let root: string;
let folder: string;
const contact = (value: string, purpose: VacancyContact['purpose'] = 'apply'): VacancyContact => ({ kind: 'telegram', value, purpose, quote: `write to ${value}` });
const processed = (contacts: VacancyContact[], language = 'ru'): PostProcessed =>
  ({ result: { vacancy: { title: 'Project Manager (Fintech)', company: 'Acme', location: '', language }, contacts }, template: 'standard', warnings: [] }) as unknown as PostProcessed;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-'));
  folder = path.join(root, 'Acme (PM) 2026-12-02 1000');
  fs.mkdirSync(folder);
  fs.writeFileSync(path.join(folder, 'CV.docx'), 'cv');
  fs.writeFileSync(path.join(folder, 'vacancy.md'), '# PM\n\n## Описание\n\nSend your CV to @anna_hr or t.me/acme_jobs. News: @acme_news. More at acme.com/careers, mail hr@acmeteam.com\n');
  const app = { createdAt: '', company: 'Acme', title: 'PM', position: 'PM', urls: ['https://acme.com/jobs/1'], sessionIds: ['s1'], cvFile: 'CV.docx', status: 'ready', readyAt: '2026-12-02T10:00:00Z' };
  writeApplication(folder, app as unknown as Application);
});

function fake(fail: string[] = [], unconfirmed: string[] = []): TelegramSender & { messages: { chatId: number; file: string; text: string; entities: unknown[] }[] } {
  const messages: { chatId: number; file: string; text: string; entities: unknown[] }[] = [];
  return {
    messages,
    resolve: async (u) => ({ chatId: u.length, title: u, chat: 'private' }),
    sendDocument: async (chatId, file, text, entities) => {
      if (fail.includes(String(chatId))) throw new Error('USER_PRIVACY_RESTRICTED');
      if (unconfirmed.includes(String(chatId))) throw new TelegramUnconfirmed();
      messages.push({ chatId, file, text, entities });
      return { messageId: 100 + messages.length };
    },
  };
}

it('reads usernames, not invite or service links', () => {
  expect(['@anna_hr', 't.me/acme_jobs', 'https://telegram.me/acme_jobs/', 'acme_jobs', 't.me/+AbCdEf', 't.me/joinchat/xyz', 'joinchat', '@ab'].map(telegramUsername))
    .toEqual(['anna_hr', 'acme_jobs', 'acme_jobs', 'acme_jobs', null, null, null, null]);
});

it('lists only the contacts written in the vacancy text as @name or t.me/name, each once (the kind of chat is the route’s)', () => {
  const p = processed([contact('@anna_hr'), contact('https://t.me/acme_jobs'), contact('@Anna_HR'), contact('@acme_news', 'other'), contact('@made_up'), contact('@careers'), contact('@acmeteam'), contact('@anna')]);
  expect(telegramContacts(p, fs.readFileSync(path.join(folder, 'vacancy.md'), 'utf8'))).toEqual([
    { username: 'anna_hr', apply: true, quote: 'write to @anna_hr', chat: 'unknown' },
    { username: 'acme_jobs', apply: true, quote: 'write to https://t.me/acme_jobs', chat: 'unknown' },
    { username: 'acme_news', apply: false, quote: 'write to @acme_news', chat: 'unknown' },
  ]);
});

it('makes the caption in the vacancy’s language, the title a link (UTF-16 offsets)', () => {
  const c = caption(processed([], 'ru'), 'https://acme.com/jobs/1');
  expect(c.text).toBe('Добрый день,\nВижу, что ищете Project Manager (Fintech).\nОтправляю своё резюме.');
  expect(c.entities).toEqual([{ offset: c.text.indexOf('Project'), length: 'Project Manager (Fintech)'.length, url: 'https://acme.com/jobs/1' }]);
  expect(caption(processed([], 'de'), '').text).toMatch(/^Hello,\nI see you are looking for a Project Manager \(Fintech\)\./);
  const dollars = processed([], 'en');
  dollars.result.vacancy.title = 'PM $$ $& bonus';
  expect(caption(dollars, '').text).toContain('looking for a PM $$ $& bonus.');
});

it('sends to the ticked contacts of the vacancy once each, writes every attempt to the audit', async () => {
  const p = processed([contact('@anna_hr'), contact('t.me/acme_jobs'), contact('@acme_news', 'other')]);
  const tg = fake([String('acme_jobs'.length)]);
  const r = await sendApplication(root, { folder, app: readApplication(folder)! }, p, ['@anna_hr', 'acme_jobs', '@stranger'], async () => tg, { now: () => new Date('2026-12-02T11:00:00Z') });
  expect(r.sent).toEqual([{ to: '@anna_hr', chatId: 7, messageId: 101, at: '2026-12-02T11:00:00.000Z' }]);
  expect(r.failed.map((f) => f.to)).toEqual(['@stranger', '@acme_jobs']);
  expect(tg.messages).toMatchObject([{ chatId: 7, file: path.join(folder, 'CV.docx'), text: expect.stringContaining('Вижу, что ищете') }]);
  expect(readApplication(folder)!.telegram!.sent).toEqual(r.sent);
  expect(readAudit(root).map((e) => [e.channel, e.action, e.to, e.ok])).toEqual([
    ['telegram', 'send', '@stranger', false],
    ['telegram', 'send', '@anna_hr', true],
    ['telegram', 'send', '@acme_jobs', false],
  ]);
  // Again: not twice to the same contact, the refusal written down too, and Telegram not asked at all.
  const again = await sendApplication(root, { folder, app: readApplication(folder)! }, p, ['anna_hr'], () => Promise.reject(new Error('not asked')));
  expect(again.sent).toEqual([]);
  expect(again.failed.map((f) => f.to)).toEqual(['@anna_hr']);
  expect(tg.messages).toHaveLength(1);
  expect(readAudit(root).at(-1)).toMatchObject({ to: '@anna_hr', ok: false });
});

it('records a send Telegram did not confirm, audits it as maybe sent, and sends it again only when the user ticks it', async () => {
  const p = processed([contact('@anna_hr')]);
  const tg = fake([], [String('anna_hr'.length)]);
  const r = await sendApplication(root, { folder, app: readApplication(folder)! }, p, ['anna_hr'], async () => tg, { now: () => new Date('2026-12-02T11:00:00Z') });
  expect(r.sent).toEqual([{ to: '@anna_hr', chatId: 7, at: '2026-12-02T11:00:00.000Z', unconfirmed: true }]);
  expect(readApplication(folder)!.telegram!.sent).toEqual(r.sent);
  expect(readAudit(root)).toMatchObject([{ to: '@anna_hr', ok: false, error: expect.stringMatching(/проверьте чат/) }]);
  // The user checked the chat and ticked it again: it goes once more, and then counts as sent.
  const again = await sendApplication(root, { folder, app: readApplication(folder)! }, p, ['anna_hr'], async () => fake());
  expect(again.sent).toMatchObject([{ to: '@anna_hr', messageId: 101 }]);
  const third = await sendApplication(root, { folder, app: readApplication(folder)! }, p, ['anna_hr'], async () => fake());
  expect(third.sent).toEqual([]);
});

it('never posts to a channel, and audits the refusal', async () => {
  const sendDocument = async () => ({ messageId: 1 });
  const channel: TelegramSender = { resolve: async (u) => ({ chatId: 1, title: u, chat: 'channel' }), sendDocument };
  const r = await sendApplication(root, { folder, app: readApplication(folder)! }, processed([contact('@anna_hr')]), ['anna_hr'], async () => channel);
  expect(r.sent).toEqual([]);
  expect(readAudit(root)).toMatchObject([{ to: '@anna_hr', ok: false, error: expect.stringMatching(/канал/) }]);
});

it('sends nothing before the changes are accepted or without a login, and writes each refusal to the audit', async () => {
  const tg = fake();
  await expect(sendApplication(root, { folder, app: readApplication(folder)! }, processed([contact('@anna_hr')]), ['anna_hr'], () => Promise.reject(new Error('Sign in to Telegram')))).rejects.toThrow(/Sign in/);
  writeApplication(folder, { ...readApplication(folder)!, readyAt: undefined, status: 'prepared' } as Application);
  await expect(sendApplication(root, { folder, app: readApplication(folder)! }, processed([contact('@anna_hr')]), ['anna_hr', 'acme_jobs'], async () => tg)).rejects.toThrow(/Принять все правки/);
  expect(tg.messages).toEqual([]);
  expect(readAudit(root).map((e) => [e.to, e.ok, e.error])).toEqual([
    ['@anna_hr', false, 'Sign in to Telegram'],
    ['@anna_hr', false, expect.stringMatching(/Принять все правки/)],
    ['@acme_jobs', false, expect.stringMatching(/Принять все правки/)],
  ]);
});

it('links by themselves only the contacts to apply to in the vacancy text and those Hirify gave; never one unlinked', () => {
  const sessions = path.join(root, 'sessions');
  fs.mkdirSync(path.join(sessions, 's1'), { recursive: true });
  fs.writeFileSync(path.join(sessions, 's1', 'result.json'), JSON.stringify(processed([contact('@anna_hr'), contact('@acme_news', 'other'), contact('@made_up')])));
  fs.writeFileSync(path.join(sessions, 's1', 'hirify.json'), JSON.stringify({ contacts: ['https://t.me/hirify_recruiter', 'hr@acme.com'] }));
  const app = readApplication(folder)!;
  expect(autoTelegram(app, folder, sessions)).toEqual([{ username: 'anna_hr', why: 'vacancy' }, { username: 'hirify_recruiter', why: 'hirify' }]);
  // Offered for the application too.
  expect(telegramContacts(processed([]), '', app, autoTelegram(app, folder, sessions)).map((c) => [c.username, c.apply])).toEqual([['anna_hr', true], ['hirify_recruiter', true]]);
  // Unlinked on the page: remembered, never linked again until linked by hand.
  const after = editVacancy({ folder, app }, sessions, { telegram: ['anna_hr'] });
  expect(after.telegram).toMatchObject({ removed: ['hirify_recruiter'], contacts: [] });
  expect(autoTelegram(after, folder, sessions).map((x) => x.username)).toEqual(['anna_hr']);
  expect(telegramContacts(processed([contact('@hirify_recruiter')]), 'hirify_recruiter', after).map((c) => c.username)).toEqual([]);
  expect(editVacancy({ folder, app: after }, sessions, { telegram: ['anna_hr', 'hirify_recruiter'] }).telegram?.removed).toBeUndefined();
});
