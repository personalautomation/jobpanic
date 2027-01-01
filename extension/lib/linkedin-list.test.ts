import { parseHTML } from 'linkedom';
import { afterEach, expect, it, vi } from 'vitest';
import { isJobList, publicVacancy, readCards } from './linkedin-list.ts';

afterEach(() => vi.unstubAllGlobals());

it("knows LinkedIn's job search by its address", () => {
  expect(isJobList('https://www.linkedin.com/jobs/search-results/?currentJobId=4490035415&keywords=ai')).toBe(true);
  for (const u of ['', 'https://www.linkedin.com/jobs/view/4490035415', 'https://www.linkedin.com/feed/', 'https://acme.com/jobs/search-results/']) expect(isJobList(u)).toBe(false);
});

it('reads the cards once each and puts the marks on them, taking away the ones gone', () => {
  const card = (id: string) => `<div role="button" componentkey="job-card-component-ref-${id}"><div componentkey="job-card-component-ref-${id}"><p>PM</p></div></div>`;
  const { document } = parseHTML(`<html><head></head><body>${card('4490035415')}${card('4502551358')}</body></html>`);
  vi.stubGlobal('document', document);
  expect(readCards({ 4490035415: { text: '72', tone: 'yes' } }).map((c) => c.id)).toEqual(['4490035415', '4502551358']);
  const marked = () => [...document.querySelectorAll('[data-jobpanic]')].map((e: any) => e.getAttribute('data-jobpanic'));
  expect(marked()).toEqual(['72']);
  readCards({});
  expect(marked()).toEqual([]);
  expect(document.querySelectorAll('style')).toHaveLength(1);
});

it("takes the vacancy from LinkedIn's public page, with the card's place and the lines kept apart", () => {
  const { document } = parseHTML(`<html><head><title>Siena AI hiring</title></head><body><h1 class="top-card-layout__title">Engineering Manager</h1>
    <a class="topcard__org-name-link"> Siena AI </a><span class="topcard__flavor--bullet">Portugal</span>
    <div class="show-more-less-html__markup"><strong>The team</strong><br><br>We are small.<ul><li>Lead</li><li>Hire</li></ul></div>
    <ul><li class="description__job-criteria-item"><h3>Employment type</h3> <span>Full-time</span></li></ul></body></html>`);
  const page = publicVacancy(document as unknown as Document, { id: '4469175280', lines: ['Engineering Manager', 'Siena AI', 'Portugal (Remote)'] })!;
  expect(page).toMatchObject({ url: 'https://www.linkedin.com/jobs/view/4469175280', title: 'Engineering Manager', company: 'Siena AI', source: 'linkedin' });
  expect(page.header.split('\n')).toEqual(['Engineering Manager', 'Siena AI', 'Portugal (Remote)', 'Portugal', 'Employment type Full-time']);
  expect(page.description).toBe('The team\n\nWe are small.\nLead\nHire');
  expect(publicVacancy(parseHTML('<html><body>Sign in</body></html>').document as unknown as Document, { id: '1', lines: [] })).toBeNull();
});
