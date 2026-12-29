import { describe, expect, it } from 'vitest';
import { matchAnalysed } from './match.ts';
import { canonicalUrl, isCompanySite, namesOneJob, postJobLink, sharedAtsHost, vacancyKey, withRole, withoutRole } from './urls.ts';
import { setConfig } from './config.ts';
import { DEFAULT_CONFIG } from './default-config.ts';

describe('isCompanySite', () => {
  it('matches the company name across subdomains and country domains', () => {
    expect(isCompanySite('https://jobs.keyrus.pt/jobs/3395050-x?utm_source=LinkedIn', 'https://keyrus.com/pt/')).toBe(true);
    expect(isCompanySite('https://careers.bcg.com/job/1', 'https://www.bcg.com')).toBe(true);
    expect(isCompanySite('https://jobs.acme.co.uk/1', 'https://acme.com')).toBe(true);
    expect(isCompanySite('https://jobs.acme.com.br/1', 'https://acme.com')).toBe(true);
  });
  it('does not take two companies for one by their subdomain or ending', () => {
    expect(isCompanySite('https://careers.abc.com/1', 'https://careers.xyz.com')).toBe(false);
    expect(isCompanySite('https://acme.co.uk/1', 'https://other.co.uk')).toBe(false);
  });
  it('never says so of an aggregator, or without a company site', () => {
    expect(isCompanySite('https://www.linkedin.com/jobs/view/1', 'https://www.linkedin.com/company/acme')).toBe(false);
    expect(isCompanySite('https://pt.indeed.com/viewjob?jk=1', 'https://indeed.com/cmp/acme')).toBe(false);
    expect(isCompanySite('https://remotejobs.example/1', 'https://acme.com')).toBe(false);
    expect(isCompanySite('https://acme.com/1', '')).toBe(false);
    expect(isCompanySite('', '')).toBe(false);
    expect(isCompanySite('http://localhost/1', 'http://localhost')).toBe(false);
  });
});

describe('canonicalUrl: parameters', () => {
  const same = (a: string, b: string) => expect(canonicalUrl(a)).toBe(canonicalUrl(b));
  const differ = (a: string, b: string) => expect(canonicalUrl(a)).not.toBe(canonicalUrl(b));

  it('drops where the visitor came from, by name and by value (real links)', () => {
    same('https://careers.bcg.com/job/BCG1/X?utm_source=linkedin&Source+=LinkedIn+Job+Board', 'https://careers.bcg.com/job/BCG1/X');
    same('https://jobs.siemens-energy.com/en_US/Jobs/FolderDetail?folderId=299892&source=LinkedIn&sourceType=PREMIUM_POST_SITE', 'https://jobs.siemens-energy.com/en_US/Jobs/FolderDetail?folderId=299892');
    same('https://app.screenloop.com/careers/otera/job_posts/8939?sl_source=x&tab=overview&igbTracker=988296386', 'https://app.screenloop.com/careers/otera/job_posts/8939');
    same('https://acme.com/job/pm?whatever=LinkedIn', 'https://acme.com/job/pm');
    same('https://acme.com/job?id=7&li_fat_id=abc&lipi=urn&trk=x', 'https://acme.com/job?id=7');
  });
  it('takes a value for a job site only as a whole, and never in a job parameter', () => {
    for (const v of ['LinkedIn', 'linkedin.com', 'www.linkedin.com', 'indeed.co.uk', 'LinkedIn Job Board', 'LinkedInJobPostings'])
      same(`https://acme.com/job/pm?x=${encodeURIComponent(v)}`, 'https://acme.com/job/pm');
    differ('https://acme.com/detail?job=linkedin-ads-manager-1', 'https://acme.com/detail?job=linkedin-ads-manager-2');
    differ('https://acme.com/detail?title=LinkedIn Ads Specialist', 'https://acme.com/detail?title=LinkedIn Ads Manager');
    differ('https://acme.com/detail?title=LinkedIn Ads Specialist', 'https://acme.com/detail');
    differ('https://acme.com/detail?job=LinkedIn', 'https://acme.com/detail?job=Indeed');
  });
  it('drops unknown parameters when the path names the job by its id (real links)', () => {
    same('https://hirify.me/jobs/1484063-payment-tech-manager?utm_source=subscription&v=1795609959', 'https://hirify.me/jobs/1484063-payment-tech-manager?v=1');
    same('https://job-boards.greenhouse.io/buzzsolutions/jobs/5457681008?gh_src=tnbs9age8us&t=3253f722teu', 'https://job-boards.greenhouse.io/buzzsolutions/jobs/5457681008');
    same('https://careers.ey.com/ey/job/X/1458857933/?feedId=337401', 'https://careers.ey.com/ey/job/X/1458857933');
    same('https://sii.pl/en/job-ads/id/38748/?sii_source=10&x=1', 'https://sii.pl/en/job-ads/id/38748');
    same('https://jobs.siemens.com/en_US/externaljobs/JobDetail/530578?source=LinkedIn&sourceType=PREMIUM_POST_SITE&x=1', 'https://jobs.siemens.com/en_US/externaljobs/JobDetail/530578');
    same('https://semarchy.careers.hibob.com/jobs/22be82e6-96f1-4f54-8a57-21f6992f002c?x=1', 'https://semarchy.careers.hibob.com/jobs/22be82e6-96f1-4f54-8a57-21f6992f002c');
  });
  it('keeps unknown parameters when the id in the path may be something else', () => {
    const glassdoor = 'https://www.glassdoor.com/job-listing/senior-project-manager-acme-JV_IC1147401_KO0,22_KE23,27.htm';
    differ(`${glassdoor}?jl=1009123456789`, `${glassdoor}?jl=1009999999999`);
    const notion = 'https://acme.notion.site/Careers-1f2e12345abc4def8123456789abcdef';
    differ(`${notion}?p=aaa&pm=c`, `${notion}?p=bbb&pm=c`);
    differ('https://acme.com/portal/123456?x=1', 'https://acme.com/portal/123456?x=2'); // no job part
    differ('https://acme.com/jobs/team-123456?x=1', 'https://acme.com/jobs/team-123456?x=2'); // the id is not first
    differ('https://acme.com/jobs/123456abc?x=1', 'https://acme.com/jobs/123456abc?x=2'); // not a whole id
    differ('https://acme.com/#/portal/123456?x=1', 'https://acme.com/#/portal/123456?x=2');
  });
  it('never makes two jobs one', () => {
    for (const k of ['jobId', 'jobid', 'job_id', 'id', 'gh_jid', 'jk', 'token', 'folderId', 'career_job_req_id', 'jobSeqNo', 'resourceId', 'resource', 'sourceJobId', 'sourceJobKey', 'position', 'p', 'title'])
      differ(`https://acme.com/careers/detail?${k}=111111`, `https://acme.com/careers/detail?${k}=222222`);
    // An id in the path can be the company's or the list's.
    for (const k of ['jobId', 'currentJobId', 'selectedJob', 'gh_jid', 'id', 'token', 'req_id', 'positionId', 'opportunityId', 'sourceJobId'])
      for (const path of ['list', 'portal', 'jobs', '#/jobs']) differ(`https://acme.com/${path}/123456?${k}=1`, `https://acme.com/${path}/123456?${k}=2`);
    differ('https://acme.com/company/123456/jobs?title=pm', 'https://acme.com/company/123456/jobs?title=dev');
    differ('https://acme.com/#/jobs?p=1', 'https://acme.com/#/jobs?p=2');
    differ('https://acme.com/?next=%2Fjob%3Fsource%3Dx%26n%3D1', 'https://acme.com/?next=%2Fjob%3Fsource%3Dx%26n%3D2');
    differ('https://acme.com/job?title=a%26b%3D1', 'https://acme.com/job?title=a&b=1');
    differ('https://www.linkedin.com/jobs/view/pm-2026001-at-acme-4123456789', 'https://www.linkedin.com/jobs/view/pm-2026001-at-acme-4987654321');
  });
  it('gives no key to a LinkedIn list (saved items, the feed, a search without a job): only a job or a post is one thing', () => {
    for (const u of ['https://www.linkedin.com/my-items/saved-posts/', 'https://www.linkedin.com/feed/', 'https://www.linkedin.com/jobs/search-results/?keywords=pm'])
      expect(canonicalUrl(u)).toBe('');
    expect(canonicalUrl('https://www.linkedin.com/posts/sarah-king_ai-share-7532087381005365250-R_-R/')).not.toBe('');
    expect(canonicalUrl('https://www.linkedin.com/feed/update/urn:li:activity:7532087381005365250/')).not.toBe('');
  });
  it('tells an address of one vacancy from a list (a Hirify link is linked only then)', () => {
    for (const u of ['https://www.linkedin.com/jobs/view/4123456789', 'https://www.linkedin.com/posts/sarah-king_ai-share-7532087381005365250-R_-R/#role=project-manager',
      'https://jobs.lever.co/acme/0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d', 'https://boards.greenhouse.io/acme/jobs/5457681008', 'https://acme.com/careers/pm-123456', 'https://acme.com/job?jobId=7', 'https://acme.com/jobs/pm-R1234', 'https://acme.com/jobs/pm_REQ12345',
      'https://jobs.intapeople.com/job/senior-project-manager-25557.aspx', 'https://acme.com/jobs/project-manager-25557',
      'https://www.careers-page.com/human-power/job/QV3W33W8', 'https://www.tecpartners.co.uk/careers/31873/index7/Tech-Lead-Cto-Permanent-Remote',
      'https://www.tecpartners.co.uk/careers/31873/index7/Tech-Lead', 'https://example.com/jobs/10115/berlin',
      'https://acme.com/jobs/berlin-10115', 'https://acme.com/jobs/austin-78701'])
      expect(namesOneJob(u)).toBe(true);
    for (const u of ['https://acme.wd3.myworkdayjobs.com/en-US/careers/job/Lisbon/Project-Manager_JR12345', 'https://apply.workable.com/acme/j/AB12CD34EF/', 'https://acme.recruitee.com/o/project-manager'])
      expect(namesOneJob(u)).toBe(true);
    // Any other address is the vacancy's id (the user's decision, 2026-12-16), slugs and short numbers included.
    for (const u of ['https://acme.com/jobs/project-manager', 'https://acme.com/careers/internships-2025', 'https://acme.com/jobs/lisbon-1000', 'https://acme.com/reports/fy2026',
      'https://acme.com/jobs/fy2026', 'https://acme.com/careers/abc123', 'https://acme.com/office/31873/jobs/pm'])
      expect(namesOneJob(u)).toBe(true);
    for (const u of ['https://acme.com/careers', 'https://acme.com/', 'https://acme.com/jobs/', 'https://acme.com/vacancies.html', 'https://boards.greenhouse.io/acme', 'https://www.linkedin.com/my-items/saved-posts/',
      'https://acme.com/jobs?page=2', 'https://jobs.lever.co/acme?team=Engineering', 'https://acme.com/careers/search?q=pm', 'https://x.com/12345/jobs', 'chrome-extension://abc/waiting.html?job=x',
      'https://acme.com/careers?gclid=abc', 'https://www.linkedin.com/feed/update/urn:li:activity:7534542812185358336/'])
      expect(namesOneJob(u)).toBe(false);
    // Lists by their words, a locale or an index page as the site's root, a search; on an ATS, a company's board (a closed job's
    // link leads there): one job only by its id.
    for (const u of ['https://acme.wd3.myworkdayjobs.com/en-US/External', 'https://join.com/companies/acme', 'https://www.comeet.com/jobs/acme',
      'https://boards.greenhouse.io/embed/job_board?for=acme', 'https://acme.com/en/', 'https://acme.com/index.html', 'https://acme.com/job-openings',
      'https://acme.com/careers/open-positions', 'https://acme.com/careers/search-results', 'https://acme.com/jobsearch'])
      expect(namesOneJob(u)).toBe(false);
    for (const u of ['https://acme.wd3.myworkdayjobs.com/en-US/External/job/Lisbon/Project-Manager_R0012345', 'https://boards.greenhouse.io/acme/jobs/4567890',
      'https://acme.com/careers/project-manager', 'https://acme.com/en/careers/research-project-manager'])
      expect(namesOneJob(u)).toBe(true);
    // Whole list words only; the form's address is the job's; an ATS job needs no number.
    for (const u of ['https://jobs.lever.co/acme/0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d/apply', 'https://acme.bamboohr.com/careers/57', 'https://acme.teamtailor.com/jobs/4567-project-manager',
      'https://acme.com/careers/paid-search-manager', 'https://acme.wd3.myworkdayjobs.com/en-US/External/job/Lisbon/Search-Engineer_R0012345', 'https://apply.workable.com/acme/j/AB12CD34EF/apply'])
      expect(namesOneJob(u)).toBe(true);
    for (const u of ['https://acme.com/vagas', 'https://acme.com/pt/carreiras', 'https://acme.com/de/karriere', 'https://acme.com/join-us', 'https://acme.com/careers/index.html'])
      expect(namesOneJob(u)).toBe(false);
  });
  it("follows the user's rules for a site: a list or one vacancy at its path, the id in a parameter or a path part under its first part", () => {
    setConfig({ ...DEFAULT_CONFIG, urlRules: [
      { host: 'lists.com', pathIs: '/team/project-manager', kind: 'list' },
      { host: 'param.com', first: 'vacancy', kind: 'idParam', param: 'vid' },
      { host: 'jobs.path.com', first: 'jobs', kind: 'idPath', part: 2 },
      { host: 'one.com', pathIs: '/careers', kind: 'job' },
      { host: 'one.com', pathIs: '', kind: 'job' },
      { host: 'old.com', path: '.*', kind: 'list' }, // of an older shape: never read
    ] });
    try {
      expect(namesOneJob('https://lists.com/team/project-manager')).toBe(false);
      expect(namesOneJob('https://lists.com/team/project-manager/apply')).toBe(false); // its form too
      expect(namesOneJob('https://lists.com/team/other')).toBe(true); // a list rule is for its own path only
      expect(namesOneJob('https://www.param.com/vacancy?vid=7&city=lisbon')).toBe(true);
      expect(namesOneJob('https://param.com/vacancy?city=lisbon')).toBe(false);
      expect(canonicalUrl('https://param.com/vacancy?vid=7&city=lisbon&utm_source=x')).toBe('https://param.com/vacancy?vid=7');
      expect(canonicalUrl('https://jobs.path.com/jobs/123/project-manager')).toBe(canonicalUrl('https://jobs.path.com/jobs/123/pm-lisbon'));
      expect(canonicalUrl('https://jobs.path.com/jobs/123/pm')).not.toBe(canonicalUrl('https://jobs.path.com/jobs/124/pm'));
      expect(namesOneJob('https://jobs.path.com/jobs/123/pm')).toBe(true);
      // The host exactly: a rule for jobs.path.com is not one for path.com or x.jobs.path.com.
      expect(canonicalUrl('https://path.com/jobs/123/project-manager')).not.toBe(canonicalUrl('https://path.com/jobs/123/pm-lisbon'));
      expect(namesOneJob('https://one.com/careers')).toBe(true); // a page the built-in rules take for a list
      expect(namesOneJob('https://one.com/careers/x/y')).toBe(true);
      // A `job` rule keeps the parameters and the hash route that tell its jobs apart.
      expect(canonicalUrl('https://one.com/careers?jobId=1')).not.toBe(canonicalUrl('https://one.com/careers?jobId=2'));
      expect(canonicalUrl('https://one.com/#/job/123')).not.toBe(canonicalUrl('https://one.com/#/job/456'));
      expect(namesOneJob('https://old.com/careers/pm')).toBe(true);
      expect(canonicalUrl('https://param.com/vacancy?VID=7')).toBe(canonicalUrl('https://param.com/vacancy?vid=7')); // a saved key's name is lowercased
    } finally {
      setConfig(DEFAULT_CONFIG);
    }
  });
  it('keeps a list path with a parameter a list unless the parameter names the job; Telegram feeds are lists', () => {
    for (const u of ['https://acme.com/job?jobId=7', 'https://t.me/pmjobs/1234', 'https://careers-hovione.icims.com/jobs/12377/project-manager/job',
      'https://acme.com/careers#/job/123', 'https://acme.com/#/job/123'])
      expect(namesOneJob(u)).toBe(true);
    for (const u of ['https://acme.com/careers?hsLang=en', 'https://acme.com/jobs?workplace=remote', 'https://acme.pt/vagas?area=ti', 'https://acme.com/jobs?sortBy=date',
      'https://acme.com/careers?position=pm', 'https://acme.com/jobs?page=2', 'https://web.telegram.org/k/#@pmjobs', 'https://web.telegram.org/a/#-1001234567890',
      'https://t.me/s/pmjobs', 'https://t.me/pmjobs', 'https://acme.com/careers#/'])
      expect(namesOneJob(u)).toBe(false);
  });
  it("prefers an id rule that finds its id to the very path's rule; one that finds none makes the page a list; host case and www. ignored", () => {
    setConfig({ ...DEFAULT_CONFIG, urlRules: [
      { host: 'one.com', first: 'oportunidades', kind: 'idParam', param: 'vaga' },
      { host: 'WWW.One.com', pathIs: '/oportunidades', kind: 'list' },
      { host: 'one.com', first: 'jobs', kind: 'idPath', part: 3 },
      { host: 'one.com', pathIs: '/vacatures#/overview', kind: 'list' },
      { host: 'one.com', pathIs: '/team', kind: 'idParam', param: 'y' }, // of another shape: never read
    ] });
    try {
      expect(namesOneJob('https://one.com/oportunidades?vaga=5')).toBe(true);
      expect(canonicalUrl('https://one.com/oportunidades?vaga=5&x=1')).toBe('https://one.com/oportunidades?vaga=5');
      expect(namesOneJob('https://one.com/oportunidades')).toBe(false); // no id here: the list rule
      expect(namesOneJob('https://one.com/jobs/12345-senior-pm')).toBe(false); // too short for the id rule: a list (pessimistic)
      expect(namesOneJob('https://one.com/oportunidades/pm')).toBe(false); // no `vaga`, no path rule: a list
      expect(namesOneJob('https://one.com/team?x=1')).toBe(true); // the default: the whole address
      // A list rule made with a hash route is for that route only.
      expect(namesOneJob('https://one.com/vacatures#/overview')).toBe(false);
      expect(namesOneJob('https://one.com/vacatures#/job/5')).toBe(true);
    } finally {
      setConfig(DEFAULT_CONFIG);
    }
  });
  it('reads a hash route only past a locale, an index page or a list word; filters keep a list a list; SAP SuccessFactors boards', () => {
    for (const u of ['https://acme.com/careers#/en', 'https://acme.com/careers#/list', 'https://acme.com/vacancies#/all', 'https://acme.com/#/',
      'https://acme.com/careers?departmentId=5', 'https://acme.com/careers?locationId=3', 'https://acme.com/careers?role=engineering',
      'https://career55.sapsf.eu/careers?company=acme'])
      expect(namesOneJob(u)).toBe(false);
    for (const u of ['https://acme.com/careers#/job/123', 'https://career55.sapsf.eu/careers?company=acme&career_job_req_id=123'])
      expect(namesOneJob(u)).toBe(true);
    expect(sharedAtsHost('https://career55.sapsf.eu/careers')).toBe(true);
    // A job's form inside the route is the job.
    expect(canonicalUrl('https://acme.com/#/job/123/apply')).toBe(canonicalUrl('https://acme.com/#/job/123'));
  });
  it('finds nothing by a list\'s address (vacancyKey)', () => {
    expect(vacancyKey('https://acme.com/careers')).toBe('');
    expect(vacancyKey('https://web.telegram.org/k/#@pmjobs')).toBe('');
    expect(vacancyKey('https://acme.com/careers/pm')).toBe(canonicalUrl('https://acme.com/careers/pm'));
  });
  it('names the role of a LinkedIn post: two roles of one post are two vacancies, one role is one', () => {
    const post = 'https://www.linkedin.com/feed/update/urn:li:activity:7534542812185358336/';
    const pm = withRole(post, { title: 'Project Manager' });
    expect(pm).toBe(`${post}#role=project-manager`);
    expect(canonicalUrl(pm)).toBe('https://www.linkedin.com/feed/update/urn:li:activity:7534542812185358336#role=project-manager');
    expect(canonicalUrl(withRole(post, { title: 'PMO Lead' }))).not.toBe(canonicalUrl(pm));
    expect(canonicalUrl(withRole(post + '?utm_source=share', { title: 'project manager!' }))).toBe(canonicalUrl(pm));
    expect(canonicalUrl(post)).not.toBe(canonicalUrl(pm));
    expect(withRole(pm, { title: 'PMO Lead' })).toBe(`${post}#role=pmo-lead`);
    expect(withoutRole(pm)).toBe(post);
    // The clean position first: one role worded differently in the title is still one key.
    expect(withRole(post, { title: 'Senior PM (Remote)', position: 'Project Manager' })).toBe(pm);
    expect(withoutRole('https://careers.acme.com/#role=4711')).toBe('https://careers.acme.com/#role=4711');
    expect(canonicalUrl(withRole(post, { title: 'Руководитель проектов' }))).toContain('#role=');
    for (const u of ['https://www.linkedin.com/jobs/view/4123456789', 'https://acme.com/jobs/1']) expect(withRole(u, { title: 'PM' })).toBe(u);
  });
  it('reads broken links', () => {
    same('https://acme.com/job?gh_jid=123?utm_source=linkedin', 'https://acme.com/job?gh_jid=123');
    same('https://acme.com/job?gh_jid=123&amp;utm_source=x', 'https://acme.com/job?gh_jid=123');
    same('https://acme.com/#/job/123456?x=1&source=y', 'https://acme.com/#/job/123456');
  });
  it('gives the same key for its own result, and different keys for different values', () => {
    const values = ['R%26D+PM', 'R+D+PM', 'C%23+dev', 'C+dev', 'ab%2Bcd', 'ab+cd', 'a%3Db', '100%25', '100%', '%2526', '%26', '%D0%9F%D0%9C', 'Менеджер',
      "it's", 'a%3Fref%3Dx%26y', 'c%3Fref%3Dx%0A%3Fref%3Dy', '+d%3Fref%3Dx+', 'a/b/', ''];
    const names = ['title', 'id', 'R%26D', '%D0%98%D0%BC%D1%8F', ''];
    for (const base of ['https://acme.com/Job/', 'https://acme.com/', 'https://acme.com/#/job/', 'https://acme.com/#!/job', 'https://acme.com/#/', 'https://acme.com/?q=a%26b#//'])
      for (const n of names) {
        const keys = values.map((v) => canonicalUrl(`${base}?${n}=${v}&B=2&b=1`));
        for (const k of keys) expect(canonicalUrl(k)).toBe(k);
        // The only equal ones: "100%25" and "100%" (both read as 100%).
        if (n === 'title') expect(new Set(keys).size).toBe(values.length - 1);
      }
    for (const u of ['https://www.linkedin.com/jobs/view/4123456789/?x=1', 'https://acme.com/Job?ID=Ab1&b=2', 'https://acme.com/#/'])
      same(canonicalUrl(u), canonicalUrl(canonicalUrl(u)));
  });
  it('matches a saved key, also one made by older rules', () => {
    const text = (p: string) => Array.from({ length: 80 }, (_, i) => p + i).join(' ');
    const saved = { id: 's', createdAt: '', description: text('a'), url: 'https://hirify.me/jobs/1484063-x?v=1795609959' };
    expect(matchAnalysed([saved], { url: 'https://hirify.me/jobs/1484063-x?v=2', description: text('b') })[0]?.sameUrl).toBe(true);
    for (const url of ['https://acme.com/role?title=R%26D+PM', 'https://acme.com/role?title=C%23+dev', 'https://acme.com/#/job?id=ab%2Bcd'])
      expect(matchAnalysed([{ ...saved, url: canonicalUrl(url) }], { url, description: text('b') })[0]?.sameUrl).toBe(true);
    // A list's address never makes two vacancies one: a vacancy opened over a list keeps its address.
    expect(matchAnalysed([{ ...saved, url: 'https://acme.com/careers' }], { url: 'https://acme.com/careers', description: text('b') })).toEqual([]);
  });
});

describe("canonicalUrl: a job's form", () => {
  it('is the job itself, on every site', () => {
    const ashby = 'https://jobs.ashbyhq.com/lilt-corporate/6b604904-a44a-4ff1-8670-212cac109f65';
    expect(canonicalUrl(`${ashby}/application`)).toBe(canonicalUrl(ashby));
    const lever = 'https://jobs.lever.co/acme/0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d';
    expect(canonicalUrl(`${lever}/apply/`)).toBe(canonicalUrl(lever));
    expect(canonicalUrl('https://acme.com/jobs/0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d/apply')).toBe(canonicalUrl('https://acme.com/jobs/0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d'));
    expect(canonicalUrl('https://apply.workable.com/acme/j/AB12CD34EF/apply/')).toBe('https://apply.workable.com/acme/j/ab12cd34ef');
  });
});

describe('the review of 2026-12-16, iteration 5', () => {
  it('drops other parameters after a number under /careers', () => {
    expect(canonicalUrl('https://acme.com/careers/1234567?department=eng')).toBe('https://acme.com/careers/1234567');
  });
  it('takes no short company name on Lever for a locale', () => {
    expect(namesOneJob('https://jobs.lever.co/hp/0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d')).toBe(true);
    expect(namesOneJob('https://jobs.lever.co/go-jek/0f8b1c2d-3e4f-4a5b-8c6d-7e8f9a0b1c2d')).toBe(true);
    expect(namesOneJob('https://jobs.lever.co/hp')).toBe(false);
    expect(namesOneJob('https://acme.wd3.myworkdayjobs.com/en-US/External')).toBe(false);
    expect(namesOneJob('https://ats.rippling.com/en-GB/acme')).toBe(false); // a locale with its region, on any ATS
  });
});

describe('canonicalUrl: a letter offering a job', () => {
  it('is its Gmail thread, one vacancy; other Gmail pages are none', () => {
    expect(canonicalUrl('https://mail.google.com/mail/?authuser=a%40b.com#all/1a2510457c2aee30')).toBe('gmail:1a2510457c2aee30');
    expect(namesOneJob('https://mail.google.com/mail/#all/1a2510457c2aee30')).toBe(true);
    expect(canonicalUrl('https://mail.google.com/mail/u/0/#inbox')).toBe('');
  });
});

describe('postJobLink', () => {
  const gh = 'https://job-boards.greenhouse.io/takealotcom/jobs/8223371';
  it('takes the one ATS link of a post, whatever else it links to', () => {
    expect(postJobLink(['https://lnkd.in/dyC7jYDN', gh])).toBe(gh);
  });
  it('takes the only outside link of a post', () => {
    expect(postJobLink(['https://lnkd.in/dyC7jYDN'])).toBe('https://lnkd.in/dyC7jYDN');
  });
  it('leaves the post when it is not sure', () => {
    expect(postJobLink([gh, 'https://jobs.lever.co/acme/123'])).toBeUndefined();
    expect(postJobLink(['https://lnkd.in/a', 'https://acme.com/careers'])).toBeUndefined();
    expect(postJobLink(['https://acme.com'])).toBeUndefined(); // the company's home page
    expect(postJobLink([])).toBeUndefined();
    expect(postJobLink(undefined)).toBeUndefined();
  });
});
