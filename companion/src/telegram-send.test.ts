import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeEach, expect, it } from 'vitest';
import type { PostProcessed, VacancyContact } from '../../shared/analysis.ts';
import { telegramUsername } from '../../shared/telegram.ts';
import { type Application, readApplication, writeApplication } from './applications.ts';
import { readAudit } from './audit.ts';
import { type TelegramSender, caption, sendApplication, telegramContacts } from './telegram-send.ts';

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
  fs.writeFileSync(path.join(folder, 'vacancy.md'), '# PM\n\n## Описание\n\nSend your CV to @anna_hr or t.me/acme_jobs. News: @acme_news\n');
  const app = { createdAt: '', company: 'Acme', title: 'PM', position: 'PM', urls: ['https://acme.com/jobs/1'], sessionIds: ['s1'], cvFile: 'CV.docx', status: 'ready', readyAt: '2026-12-02T10:00:00Z' };
  writeApplication(folder, app as unknown as Application);
});

function fake(fail: string[] = []): TelegramSender & { messages: { chatId: number; file: string; text: string; entities: unknown[] }[] } {
  const messages: { chatId: number; file: string; text: string; entities: unknown[] }[] = [];
  return {
    messages,
    resolve: async (u) => ({ chatId: u.length, title: u }),
    sendDocument: async (chatId, file, text, entities) => {
      if (fail.includes(String(chatId))) throw new Error('USER_PRIVACY_RESTRICTED');
      messages.push({ chatId, file, text, entities });
      return { messageId: 100 + messages.length };
    },
  };
}

it('reads usernames, not invite or service links', () => {
  expect(['@anna_hr', 't.me/acme_jobs', 'https://telegram.me/acme_jobs/', 'acme_jobs', 't.me/+AbCdEf', 't.me/joinchat/xyz', 'joinchat', '@ab'].map(telegramUsername))
    .toEqual(['anna_hr', 'acme_jobs', 'acme_jobs', 'acme_jobs', null, null, null, null]);
});

it('lists only the contacts that are in the vacancy text, each once', () => {
  const p = processed([contact('@anna_hr'), contact('https://t.me/acme_jobs'), contact('@Anna_HR'), contact('@acme_news', 'other'), contact('@made_up')]);
  expect(telegramContacts(p, fs.readFileSync(path.join(folder, 'vacancy.md'), 'utf8'))).toEqual([
    { username: 'anna_hr', apply: true, quote: 'write to @anna_hr' },
    { username: 'acme_jobs', apply: true, quote: 'write to https://t.me/acme_jobs' },
    { username: 'acme_news', apply: false, quote: 'write to @acme_news' },
  ]);
});

it('makes the caption in the vacancy’s language, the title a link (UTF-16 offsets)', () => {
  const c = caption(processed([], 'ru'), 'https://acme.com/jobs/1');
  expect(c.text).toBe('Добрый день,\nВижу, что ищете Project Manager (Fintech).\nОтправляю своё резюме.');
  expect(c.entities).toEqual([{ offset: c.text.indexOf('Project'), length: 'Project Manager (Fintech)'.length, url: 'https://acme.com/jobs/1' }]);
  expect(caption(processed([], 'de'), '').text).toMatch(/^Hello,\nI see you are looking for a Project Manager \(Fintech\)\./);
});

it('sends to the ticked contacts of the vacancy once each, writes every attempt to the audit', async () => {
  const p = processed([contact('@anna_hr'), contact('t.me/acme_jobs'), contact('@acme_news', 'other')]);
  const tg = fake([String('acme_jobs'.length)]);
  const r = await sendApplication(root, { folder, app: readApplication(folder)! }, p, ['@anna_hr', 'acme_jobs', '@stranger'], tg, () => new Date('2026-12-02T11:00:00Z'));
  expect(r.sent).toEqual([{ to: '@anna_hr', chatId: 7, messageId: 101, at: '2026-12-02T11:00:00.000Z' }]);
  expect(r.failed.map((f) => f.to)).toEqual(['@acme_jobs', '@stranger']);
  expect(tg.messages).toMatchObject([{ chatId: 7, file: path.join(folder, 'CV.docx'), text: expect.stringContaining('Вижу, что ищете') }]);
  expect(readApplication(folder)!.telegram!.sent).toEqual(r.sent);
  expect(readAudit(root).map((e) => [e.channel, e.action, e.to, e.ok])).toEqual([
    ['telegram', 'send', '@anna_hr', true],
    ['telegram', 'send', '@acme_jobs', false],
    ['telegram', 'send', '@stranger', false],
  ]);
  // Again: not twice to the same contact.
  const again = await sendApplication(root, { folder, app: readApplication(folder)! }, p, ['anna_hr'], tg);
  expect(again.sent).toEqual([]);
  expect(tg.messages).toHaveLength(1);
});

it('sends nothing before the changes are accepted', async () => {
  writeApplication(folder, { ...readApplication(folder)!, readyAt: undefined, status: 'prepared' } as Application);
  const tg = fake();
  await expect(sendApplication(root, { folder, app: readApplication(folder)! }, processed([contact('@anna_hr')]), ['anna_hr'], tg)).rejects.toThrow(/Принять все правки/);
  expect(tg.messages).toEqual([]);
});
