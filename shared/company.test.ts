import { describe, expect, it } from 'vitest';
import { companiesOf, isNamed, mentionsAnyName, sameCompany, sentTo, shareCompany, siteOf } from './company.ts';

describe('sameCompany', () => {
  it.each([
    ['Boston Consulting Group (BCG)', 'BCG'],
    ['Boston Consulting Group (BCG)', 'Boston Consulting Group'],
    ['AgileEngine (TeamViewer)', 'AgileEngine'],
    ['Morson (recruitment agency, client undisclosed)', 'Morson'],
    ['McKinsey & Company', 'mckinsey'],
    ['Masentó Group', 'Masento'],
    ['Siemens S.A.', 'Siemens AG'],
    ['SAS Group', 'SAS'],
  ])('%s = %s', (a, b) => {
    expect(sameCompany(a, b)).toBe(true);
    expect(sameCompany(b, a)).toBe(true);
  });
  it.each([
    ['Siemens S.A.', 'Siemens Energy'],
    ['Acme (Portugal)', 'Other (Portugal)'],
    ['Acme (Remote)', 'Remote'],
    ['AgileEngine (TeamViewer)', 'TeamViewer'],
    ['Boston Consulting Group (BCG)', 'Bain Capital Group (BCG)'],
    ['Global Payments', 'Global'],
    ['Air France', 'Air Portugal'],
    ['', ''],
  ])('%s is not %s', (a, b) => expect(sameCompany(a, b)).toBe(false));
  // The same wording in two vacancies is not the same company.
  it.each([
    ['Не указана', 'Не указана (европейская энергетическая компания)', 'Название не указано', 'Неизвестно', 'Компания конфиденциальна', 'Наш клиент', 'Клиент Morson', 'Клиент (не раскрыт)', 'Крупный банк', 'Финтех-стартап'],
    ['Not specified', 'N/A', 'Undisclosed', 'Confidential Ltd', 'Our client in Berlin', 'Hays client', 'Leading fintech company', 'Law firm', 'Stealth startup', '—'],
  ].flat())('%s matches nothing', (x) => expect(isNamed(x)).toBe(false));
  it.each(['Nebius', 'SAS', 'U.S. Bank', 'Bain & Company', 'Банк Открытие', 'Novo Nordisk', 'Northern Trust', 'Oliver Peters (рекрутинговое агентство, клиент не назван)'])('%s is a name', (x) =>
    expect(isNamed(x)).toBe(true));
});

it('a vacancy is of a company by any of its names, a site among those by hand too', () => {
  const v = { company: 'WhyBrilliant', companies: ['alteos.com'] };
  expect(companiesOf(v)).toEqual(['WhyBrilliant', 'alteos.com', 'alteos']);
  expect(companiesOf({ company: 'X', companies: ['acme.co.uk', 'Acme Inc.', 'x.ai', 'E.ON'] }).slice(5)).toEqual(['acme']);
  expect(['https://www.alteos.com/en', 'careers.alteos.com', 'Alteos', 'Alteos Inc.', 'www.acme.co.uk/jobs'].map(siteOf)).toEqual(['alteos.com', 'alteos.com', '', '', 'acme.co.uk']);
  // In a letter a site counts whole only.
  expect(mentionsAnyName('From: anna alteos com', v)).toBe(true);
  expect(mentionsAnyName('Confirm booking your interview by e-mail', { company: 'X', companies: ['booking.com', 'E.ON'] })).toBe(false);
  expect(shareCompany(v, { company: 'Alteos GmbH' })).toBe(true);
  expect(shareCompany({ company: 'whybrilliant' }, v)).toBe(true);
  expect(shareCompany(v, { company: 'Alteos Energy' })).toBe(false);
  expect(sentTo([{ ...v, status: 'applied' as const }], { company: 'Alteos' })).toHaveLength(1);
});

it('sentTo: only what was sent, the newest first', () => {
  const app = (title: string, status: 'ready' | 'applied', appliedAt?: string) => ({ company: 'Acme', title, status, appliedAt });
  const apps = [app('a', 'applied', '2026-01-01'), app('b', 'ready'), app('c', 'applied', '2026-01-02'), { ...app('d', 'applied'), company: 'Other' }];
  expect(sentTo(apps, { company: 'ACME Ltd.' }).map((a) => a.title)).toEqual(['c', 'a']);
});
