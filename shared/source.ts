// The search for the original posting: what the companion and the extension share.

export interface SourceResult {
  status: 'already_source' | 'found' | 'candidates' | 'not_found' | 'error';
  method?: string;
  url?: string;
  similarity?: number;
  titleSimilarity?: number;
  candidates?: { url: string; similarity: number; titleSimilarity: number; method: string }[];
  companyWebsite?: string;
  error?: string;
  checkedAt: string;
}

/** A company's board on an applicant tracking system. */
export interface BoardRef {
  ats: string;
  slug: string;
  url: string;
}

export interface WebVacancy {
  company: string;
  title: string;
  location: string;
  url: string;
  description: string;
}

export interface WebAnswer {
  company_website: string;
  candidates: { url: string; title: string; note: string }[];
}

/** The web search of an analysis, saved as source-web.json of its session (its cost counts there). */
export interface WebSearch {
  candidates: { url: string; title: string; note?: string; method: string }[];
  companyWebsite: string;
  costUsd: number | null;
  raw: unknown;
}

export const WEB_SCHEMA = {
  type: 'object',
  properties: {
    company_website: { type: 'string', description: 'Official website of the company, empty if unknown' },
    candidates: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          url: { type: 'string', description: 'Direct URL of the posting page itself' },
          title: { type: 'string' },
          note: { type: 'string', description: 'Where it was found, short (kept in source.json, not shown in the panel)' },
        },
        required: ['url', 'title', 'note'],
        additionalProperties: false,
      },
    },
  },
  required: ['company_website', 'candidates'],
  additionalProperties: false,
};

export const WEB_SYSTEM = `You find the original posting of a job vacancy: the page on the company's own website or on its
applicant tracking system (Greenhouse, Lever, Workday, Ashby, SmartRecruiters, Workable, Teamtailor,
Personio, Zoho Recruit, BambooHR, Recruitee and similar). Steps: identify the official company website,
find its careers or jobs page, find the posting with this title (location helps to tell similar roles apart).
Return direct URLs of the posting page itself, best first, at most 3. Never return job aggregators or job
boards of other companies (LinkedIn, Indeed, Glassdoor, Welcome to the Jungle, Djinni, Himalayas, Wellfound,
RemoteOK and the like), list pages or search results. Use only URLs you actually saw in search results or
fetched pages, never construct them. If the posting cannot be found, return an empty list.`;

export const webPrompt = (v: WebVacancy): string =>
  [
    `Company: ${v.company}`,
    `Job title: ${v.title}`,
    `Location: ${v.location}`,
    `Seen at: ${v.url}`,
    `Beginning of the description:\n${v.description.slice(0, 1500)}`,
  ].join('\n');

export const webSearch = (out: { result: WebAnswer; raw: unknown; costUsd: number | null }): WebSearch => ({
  candidates: out.result.candidates.slice(0, 3).map((c) => ({ url: c.url, title: c.title, note: c.note, method: 'web' })),
  companyWebsite: out.result.company_website,
  costUsd: out.costUsd,
  raw: out.raw,
});
