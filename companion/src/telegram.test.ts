import { describe, expect, it } from 'vitest';
import { vacanciesOf } from './telegram.ts';

const text = (t: string, entities: { offset: number; length: number; url: string }[] = []) => ({
  '@type': 'message',
  content: { '@type': 'messageText', text: { text: t, entities: entities.map((e) => ({ offset: e.offset, length: e.length, type: { '@type': 'textEntityTypeTextUrl', url: e.url } })) } },
});

describe('vacanciesOf', () => {
  it('gives one vacancy with the first line as its title, its link once', () => {
    const m = { ...text('Director of AI в Tenth Revolution Group\nRemote', [{ offset: 0, length: 14, url: 'https://hirify.me/jobs/1526524-director-of-ai' }]), reply_markup: { rows: [[{ text: 'Открыть', type: { url: 'https://hirify.me/jobs/1526524-director-of-ai' } }]] } };
    expect(vacanciesOf(m)).toEqual([{ slug: '1526524-director-of-ai', title: 'Director of AI в Tenth Revolution Group' }]);
  });
  it('splits a message with several vacancies, each titled by its link', () => {
    const t = '🏢 Новые компании\nSenior Project Manager (Digital)\nProject Manager (Salesforce)';
    const m = text(t, [
      { offset: t.indexOf('Senior'), length: 'Senior Project Manager (Digital)'.length, url: 'https://hirify.me/jobs/1529086-senior-project-manager-digital' },
      { offset: t.indexOf('Project Manager (S'), length: 'Project Manager (Salesforce)'.length, url: 'https://hirify.me/jobs/1529691-salesforce-project-manager' },
    ]);
    expect(vacanciesOf(m)).toEqual([
      { slug: '1529086-senior-project-manager-digital', title: 'Senior Project Manager (Digital)' },
      { slug: '1529691-salesforce-project-manager', title: 'Project Manager (Salesforce)' },
    ]);
  });
  it('gives none for a message without a vacancy, a search link too', () => {
    expect(vacanciesOf(text('Остальные можно посмотреть здесь: https://hirify.me/?search=Staffworx&params=title,company'))).toEqual([]);
  });
  it("gives none for news of an application, also when it links to the vacancy: the mail check reads it", () => {
    const m = { ...text('Отказ по отклику на Project Manager'), reply_markup: { rows: [[{ text: 'Открыть на сайте', type: { url: 'https://hirify.me/applications/56195' } }, { text: 'Вакансия', type: { url: 'https://hirify.me/jobs/1500000-project-manager' } }]] } };
    expect(vacanciesOf(m)).toEqual([]);
  });
});
