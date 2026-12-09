import { describe, expect, it } from 'vitest';
import { similarity } from '../../shared/similarity.ts';
import { canonicalUrl } from '../../shared/urls.ts';
import { applicationFolderName } from './applications.ts';
import { parseVacancyMd } from './vacancy-match.ts';

describe('canonicalUrl', () => {
  it('uses the LinkedIn job id from the job page and from search', () => {
    expect(canonicalUrl('https://www.linkedin.com/jobs/view/4123456789/?refId=abc')).toBe('linkedin:4123456789');
    expect(canonicalUrl('https://www.linkedin.com/jobs/search/?currentJobId=4123456789&keywords=pm')).toBe('linkedin:4123456789');
  });
  it('drops query and trailing slash elsewhere', () => {
    expect(canonicalUrl('https://jobs.lever.co/acme/abc-123/?lever-source=LinkedIn')).toBe('https://jobs.lever.co/acme/abc-123');
  });
  it('keeps hash routes of single-page career sites', () => {
    expect(canonicalUrl('https://careers.acme.com/#/job/123')).not.toBe(canonicalUrl('https://careers.acme.com/#/job/456'));
    expect(canonicalUrl('https://acme.com/jobs/1#apply')).toBe('https://acme.com/jobs/1');
    expect(canonicalUrl('https://careers.acme.com/#/job/1?utm_source=linkedin')).toBe(canonicalUrl('https://careers.acme.com/#/job/1'));
  });
  it('gives no key for a missing or broken URL', () => {
    expect(canonicalUrl('')).toBe('');
    expect(canonicalUrl('not a url')).toBe('');
  });
  it('keeps query parameters that identify the job', () => {
    expect(canonicalUrl('https://acme.com/careers/?gh_jid=111&utm_source=x')).toBe('https://acme.com/careers?gh_jid=111');
    expect(canonicalUrl('https://acme.com/careers/?gh_jid=111')).not.toBe(canonicalUrl('https://acme.com/careers/?gh_jid=222'));
    expect(canonicalUrl('https://pt.indeed.com/viewjob?jk=abc&from=serp&tk=1')).toBe('https://pt.indeed.com/viewjob?jk=abc');
  });
});

describe('parseVacancyMd', () => {
  it('splits the saved file, keeping a repeated heading inside the description', () => {
    const md = '# PM\n\nAcme\n\nURL: https://acme.com/1\nИсточник текста: page\n\n## Шапка\n\nLisbon\n\n## Описание\n\nOne\n\n## Описание\n\nTwo\n';
    const want = { url: 'https://acme.com/1', header: 'Lisbon', description: 'One\n\n## Описание\n\nTwo' };
    expect(parseVacancyMd(md)).toEqual(want);
    expect(parseVacancyMd(md.replace(/\n/g, '\r\n'))).toEqual(want);
  });
  it('handles an empty header and a file without the headings', () => {
    expect(parseVacancyMd('# PM\n\nURL: u\n\n## Шапка\n\n\n\n## Описание\n\nText\n')).toEqual({ url: 'u', header: '', description: 'Text' });
    expect(parseVacancyMd('Just text')).toEqual({ url: '', header: '', description: 'Just text' });
    expect(parseVacancyMd('## Описание\n\nText')).toEqual({ url: '', header: '', description: 'Text' });
  });
});

describe('similarity', () => {
  const about = 'Acme builds payment software for banks in Europe. We value ownership and kindness. Benefits: health insurance, gym, learning budget. ';
  const pmA = about + 'We need a Project Manager to run the core banking migration, manage vendors, budget and risks, and report to the steering committee. PRINCE2 required.';
  const pmB = about + 'We need a Project Manager for our mobile app team: run Scrum ceremonies, own the release calendar, work with designers and QA on iOS and Android.';
  it('is high for the same ad with small edits', () => {
    expect(similarity(pmA, pmA.replace('PRINCE2 required.', 'PRINCE2 or PMP required.'))).toBeGreaterThan(0.85);
  });
  it('is below the "similar" threshold for two different PM roles of one company', () => {
    expect(similarity(pmA, pmB)).toBeLessThan(0.6);
  });
});

describe('applicationFolderName', () => {
  it('ends with date and time, without forbidden characters', () => {
    expect(applicationFolderName('Acme/Inc', 'PM: Core', new Date(2026, 10, 24, 11, 57))).toBe('Acme Inc (PM Core) 2026-11-24 1157');
  });
});

import { copyName } from './cv.ts';
describe('copyName', () => {
  it('adds "_" when the copy has the Position section', () => {
    expect(copyName('CV_DoeAlex.docx', true)).toBe('CV_DoeAlex_.docx');
    expect(copyName('CV_DoeAlex.docx', false)).toBe('CV_DoeAlex.docx');
    expect(copyName('CV_PMO_DoeAlex_.docx', false)).toBe('CV_PMO_DoeAlex.docx');
    expect(copyName('CV_PMO_DoeAlex_.docx', true)).toBe('CV_PMO_DoeAlex_.docx');
  });
});
